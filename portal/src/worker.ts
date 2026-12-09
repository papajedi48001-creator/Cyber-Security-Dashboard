// Portal background worker: run beside the web process (`npm run worker`).
// Polls Wazuh, opens incidents, watches source health and port exposure, sends
// notifications, and (when configured) imports GDCC backup evidence, checks
// each connection of the GDCC database replica (Portal, HOSxP) and the replica
// servers added in System Settings, and hands held
// HOSxP backup file requests to GDCC.

import { randomUUID } from "node:crypto";
import { prisma } from "./lib/db/client";
import { PrismaIntakeStore } from "./lib/db/intake-store";
import { PrismaReplicaStore, readReplicaStatusOnce, replicaStatusReader } from "./lib/db/replica-store";
import { processEvidenceInbox } from "./lib/backups/inbox";
import { readFilesStatus, writeDestroyInstruction } from "./lib/backup-files/exchange";
import { evaluateFilesStatus } from "./lib/backup-files/status";
import { createReplicaMonitor } from "./lib/replica/service";
import { runComparison } from "./lib/replica/table-compare";
import { openSqlSession } from "./lib/db/table-compare-store";
import { getServices } from "./lib/server/context";
import { silentSources } from "./lib/sources";
import { createIndexerClient, httpsTransport, type WazuhAlertSource } from "./lib/wazuh/client";
import { pollWazuhAlerts } from "./lib/wazuh/poller";
import { isModuleEnabled, moduleForCycle } from "./lib/modules/registry";
import { createWorkerCycles } from "./lib/worker/cycles";

const NOTIFY_INTERVAL_MS = 30_000;
const SOURCE_HEALTH_INTERVAL_MS = 60_000;
const PORT_INTERVAL_MS = 5 * 60_000;
const WAF_INTERVAL_MS = 15 * 60_000;
const BACKUP_INBOX_INTERVAL_MS = 5 * 60_000;
const REPLICA_INTERVAL_MS = 5 * 60_000;
/** How often the worker looks for due table comparisons; each pair has its own interval (15-1440 min). */
const TABLE_COMPARE_TICK_MS = 60_000;
const BACKUP_FILES_INTERVAL_MS = 5 * 60_000;

const log = (event: string, detail: Record<string, unknown>) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));

const { config, audit, incidents, notifier, ports, waf, backups, backupFiles, replicas, modules, connectors, replicaServers, tableCompare, tableCompareResults } = getServices();
const inbox = config.backupEvidenceInbox;
const gdccFiles = config.gdccFiles;
const readReplica = config.replicaMonitorUrl ? replicaStatusReader(config.replicaMonitorUrl) : null;
const replicaMonitors = readReplica
  ? replicas.map((target) => ({
      source: target.source,
      check: createReplicaMonitor({ target, fetchStatus: readReplica(target.connection), store: target.store }).check,
    }))
  : [];
// Credentials come from System Settings › การเชื่อมต่อ (seeded once from the
// environment) and are resolved on every poll, so a change needs no restart.
const transport = httpsTransport(config.wazuh.caCertPath);
const source: WazuhAlertSource = {
  async searchAlerts(query) {
    const indexer = await connectors.effective("wazuh-indexer");
    if (!indexer?.username || !indexer.secret) throw new Error("ยังไม่ได้ตั้งค่าการเชื่อมต่อ Wazuh Indexer");
    return createIndexerClient({ baseUrl: indexer.target.replace(/\/$/, ""), username: indexer.username, password: indexer.secret, transport }).searchAlerts(query);
  },
};
void connectors.bootstrap().catch((error) => log("connectors.bootstrap_failed", { error: String(error).slice(0, 200) }));
const intakeStore = new PrismaIntakeStore(prisma);

const cycles = createWorkerCycles({
  poll: () => pollWazuhAlerts({ source, store: intakeStore, audit, dashboardUrl: config.wazuh.dashboardUrl }),
  incidents,
  notifier,
  silentSources: () => silentSources(prisma, config.wazuh.pollIntervalSeconds),
  portFindings: ports.findingsForIncidents,
  refreshWaf: waf.refresh,
  importBackupInbox: inbox
    ? (correlationId) => processEvidenceInbox(inbox, (csv, source) => backups.importSystemReport(csv, source, correlationId))
    : undefined,
  syncBackupFiles: gdccFiles
    ? async (correlationId) => {
        const view = evaluateFilesStatus(await readFilesStatus(gdccFiles.statusPath), new Date());
        const reconciled = await backupFiles.reconcile(view, correlationId);
        const outbox = gdccFiles.requestsOutbox;
        const exported = outbox ? await backupFiles.exportDue((instruction) => writeDestroyInstruction(outbox, instruction), correlationId) : { sent: 0 };
        return { state: view.state, ...reconciled, ...exported };
      }
    : undefined,
  checkReplicas: replicaMonitors,
  // Servers added in System Settings › เครื่อง replica (ADR 0018): read on every run, so no restart is needed.
  checkReplicaServers: async () =>
    (await replicaServers.enabledTargets()).map((server) => ({
      source: server.source,
      check: createReplicaMonitor({
        target: { source: server.source, subject: server.subject, where: server.subject },
        fetchStatus: () => readReplicaStatusOnce(server.url, server.connection),
        store: new PrismaReplicaStore(prisma, server.source),
      }).check,
    })),
  // Table comparisons (ADR 0019): a pair is marked as run before it starts, so a failing pair waits
  // its full interval instead of retrying every minute against a production master.
  compareTables: async () => {
    const now = new Date();
    const pairs = [];
    for (const job of await tableCompare.duePairs(now)) {
      await tableCompare.markRun(job.id, now);
      const results = await runComparison(job, openSqlSession);
      for (const { table, result } of results) await tableCompareResults.save(job.id, table, result);
      pairs.push({ id: job.id, tables: results.length, errors: results.filter((r) => r.result.master.error || r.result.replica.error).length });
    }
    return pairs.length ? { pairs } : { status: "nothing_due" };
  },
  log,
  newCorrelationId: randomUUID,
});

let stopping = false;
const timers = new Map<string, NodeJS.Timeout>();

/** Runs a cycle, then waits the full interval before the next one, so runs never overlap. */
function every(name: string, intervalMs: number, cycle: () => Promise<void>) {
  const moduleId = moduleForCycle(name);
  const run = async () => {
    // A disabled module is not polled; its stored records stay (ADR 0014).
    const enabled = moduleId ? isModuleEnabled(moduleId, await modules.settings().catch(() => ({}))) : true;
    if (enabled) await cycle();
    if (!stopping) timers.set(name, setTimeout(run, intervalMs));
  };
  void run();
}

if (notifier.channelsConfigured.length === 0) log("notifications.unconfigured", { message: "no Email or LINE channel configured" });
log("worker.started", { pollIntervalSeconds: config.wazuh.pollIntervalSeconds, channels: notifier.channelsConfigured });
every("intake", config.wazuh.pollIntervalSeconds * 1000, cycles.intake);
every("source_health", SOURCE_HEALTH_INTERVAL_MS, cycles.sourceHealth);
every("ports", PORT_INTERVAL_MS, cycles.ports);
every("cloudflare_waf", WAF_INTERVAL_MS, cycles.waf);
every("notifications", NOTIFY_INTERVAL_MS, cycles.notifications);
if (inbox) every("backup_inbox", BACKUP_INBOX_INTERVAL_MS, cycles.backupInbox);
if (replicaMonitors.length) every("replica", REPLICA_INTERVAL_MS, cycles.replica);
every("replica_servers", REPLICA_INTERVAL_MS, cycles.replicaServers);
every("table_compare", TABLE_COMPARE_TICK_MS, cycles.tableCompare);
if (gdccFiles) every("backup_files", BACKUP_FILES_INTERVAL_MS, cycles.backupFiles);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    stopping = true;
    timers.forEach(clearTimeout);
    log("worker.stopping", { signal });
    await prisma.$disconnect();
    process.exit(0);
  });
}
