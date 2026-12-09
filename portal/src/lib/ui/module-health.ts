// Health of every monitored area for the overview board and the status lights of the split layout.
// Rule from CLAUDE.md: missing or stale data is "unknown", never "ok".

import { prisma } from "@/lib/db/client";
import type { ValidSession } from "@/lib/auth/service";
import { slaState } from "@/lib/incidents/sla";
import type { ModuleId } from "@/lib/modules/registry";
import { loadSummary } from "@/lib/reporting/incident-summary";
import { getServices } from "@/lib/server/context";
import { getSourceOverview } from "@/lib/sources";
import { replicaDetail, replicaView } from "@/lib/replica/status";
import { evaluatePairs } from "@/lib/db-replica/report";
import { loadServerStatuses, loadTableComparisons } from "@/lib/replica/server-status";
import { readFilesStatus } from "@/lib/backup-files/exchange";
import { evaluateFilesStatus } from "@/lib/backup-files/status";
import {
  backupModuleTriage,
  backupsTriage,
  dbReplicaTriage,
  duoTriage,
  gdccFilesTriage,
  incidentsTriage,
  notificationsTriage,
  portsTriage,
  replicasTriage,
  sourcesTriage,
  wafTriage,
  type Triage,
} from "@/lib/ui/triage";

export async function loadModuleHealth(session: ValidSession, now = new Date()) {
  const { config, incidents, notifier, backups, ports, waf, duo, modules, replicas } = getServices();
  const [portSnap, wafSummary, duoStatus] = await Promise.all([
    ports.getSnapshot(session.user),
    waf.getSampledWafSummary(session.user),
    duo.getStatus(session.user),
  ]);
  const openExposures = portSnap.exposures.filter((f) => f.classification === "UNAPPROVED" || f.classification === "EXCEPTION_EXPIRED");
  const [open, sources, failures, backupStatus] = await Promise.all([
    incidents.listIncidents(session.user, { view: "open" }),
    getSourceOverview(prisma, session.user, config.wazuh.pollIntervalSeconds, now),
    notifier.openFailures(),
    backups.listBackupStatus(session.user),
  ]);
  // GDCC replica checks (ADR 0009, ADR 0010) are written by the worker; old or missing checks show as unknown.
  const replicaStates = await Promise.all(
    replicas.map(async (r) => {
      const view = replicaView(r.configured ? await r.store.latest() : null, r.configured, now);
      return { subject: r.subject, state: view.state, detail: replicaDetail(view.check, view.state) };
    }),
  );
  // HOSxP backup files on GDCC (ADR 0011): read-only status report; missing or old shows as unknown.
  const gdccFiles = evaluateFilesStatus(config.gdccFiles ? await readFilesStatus(config.gdccFiles.statusPath) : null, now);
  const gdccTriage = gdccFilesTriage({ configured: Boolean(config.gdccFiles), ...gdccFiles });
  const backupProblems = backupStatus.filter((b) => b.health !== "ok");
  const unverified = backupStatus.filter((b) => b.recovery !== "verified").length;
  const summary = await loadSummary(prisma, sources.sources, now);
  const attention = open.filter((i) => ["breached", "due_soon"].includes(slaState(i, now)));
  const unhealthy = sources.sources.filter((s) => s.status !== "healthy");

  // One tile per enabled module the role may open (ADR 0014), plus notifications from the core.
  const notifications = notificationsTriage({ channels: notifier.channelsConfigured.length, failures: failures.length });
  const triageFor: Partial<Record<ModuleId, Triage>> = {
    incidents: incidentsTriage({ open: summary.open, attention: attention.length }),
    "log-sources": sourcesTriage({ connectorFresh: sources.connector.status === "fresh", statuses: sources.sources.map((s) => s.status) }),
    // Tracked backup jobs only, and only when there are any: the GDCC files and replica have their own tiles.
    ...(backupStatus.length > 0 ? { "cloud-backup": backupsTriage({ healths: backupStatus.map((b) => b.health), unverified }) } : {}),
    "db-replica": dbReplicaTriage(
      evaluatePairs(await getServices().replicaReports.all(), now),
      (await loadServerStatuses(now)).map((s) => ({ name: s.name, state: s.view.state })),
      (await loadTableComparisons(now)).flatMap((c) => c.tables.map((t) => ({ table: t.table, state: t.state }))),
    ),
    "port-exposure": portsTriage({ scanStatus: portSnap.scan.status, openExposures: openExposures.length }),
    "cloud-waf": wafTriage({ status: wafSummary.status }),
    duo: duoTriage({ state: duoStatus.state as Parameters<typeof duoTriage>[0]["state"] }),
  };
  const replicaTriage = replicasTriage(replicaStates);
  // One light per module for the split layout: the Backup module shows its worst part.
  const lights: Partial<Record<ModuleId, Triage>> = {
    ...triageFor,
    "cloud-backup": backupModuleTriage({
      jobsTracked: backupStatus.length,
      jobs: backupsTriage({ healths: backupStatus.map((b) => b.health), unverified }),
      parts: [
        { name: "ไฟล์ HOSxP ที่ GDCC", triage: gdccTriage },
        { name: "HOSxP Replicate >> GDCC", triage: replicaTriage },
      ],
    }),
  };
  return { modules, notifier, portSnap, wafSummary, duoStatus, openExposures, sources, failures, backupStatus, replicaStates, replicaTriage, gdccFiles, gdccTriage, backupProblems, unverified, summary, attention, unhealthy, triageFor, notifications, lights };
}
