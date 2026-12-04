// MariaDB Replica module (ADR 0016): the Replica Reporter on each database host
// sends a db-replica-report/v1 report. The Portal keeps the latest report per
// pair and side and compares master with replica. Reports never carry row data:
// database names, file sizes, table counts and replication status only.

import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const REPORT_FORMAT = "db-replica-report/v1";
/** A report older than this is stale: shown as unknown, never healthy. */
export const REPORT_STALE_SECONDS = 300;
/** Same lag threshold as the GDCC replica checks. */
export const MAX_HEALTHY_LAG_SECONDS = 300;
/** Database sizes that differ by more than this are flagged. */
export const SIZE_TOLERANCE = 0.02;
export const MAX_REPORT_BYTES = 64 * 1024;

export const SYSTEM_DATABASES = new Set(["mysql", "information_schema", "performance_schema", "sys"]);

const UTC_STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const NAME = /^[A-Za-z0-9_$-]{1,64}$/;
const bytes = z.number().int().nonnegative();
const text = (max: number) => z.string().max(max * 4).transform((s) => sanitizeReportText(s).slice(0, max));

const schema = z.object({
  format: z.literal(REPORT_FORMAT),
  pair: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  side: z.enum(["master", "replica"]),
  host: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
  generated_at: z.string().regex(UTC_STAMP).transform((s) => new Date(s)),
  /** Replica side only: the replication connection's status. */
  replication: z
    .object({
      connection: z.string().regex(/^[A-Za-z0-9_-]{0,64}$/),
      io_running: z.boolean(),
      sql_running: z.boolean(),
      seconds_behind_master: z.number().int().nonnegative().nullable(),
      gtid_io_pos: z.string().regex(/^[0-9,-]{0,512}$/).nullable(),
      gtid_slave_pos: z.string().regex(/^[0-9,-]{0,512}$/).nullable(),
      last_errno: z.number().int().nonnegative(),
      last_error: text(300),
      master_log_file: z.string().regex(/^[A-Za-z0-9._-]{0,128}$/).nullable(),
      read_master_log_pos: z.number().int().nonnegative().nullable(),
      relay_master_log_file: z.string().regex(/^[A-Za-z0-9._-]{0,128}$/).nullable(),
      exec_master_log_pos: z.number().int().nonnegative().nullable(),
    })
    .nullable()
    .optional(),
  /** Master side only: the current binlog position. */
  binlog: z
    .object({
      file: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
      position: z.number().int().nonnegative(),
      gtid_binlog_pos: z.string().regex(/^[0-9,-]{0,512}$/).nullable(),
      files: z.number().int().nonnegative(),
      total_bytes: bytes,
    })
    .nullable()
    .optional(),
  /** Databases the replica copies (its replication filter); null means all. */
  replicated_databases: z.array(z.string().regex(NAME)).max(200).nullable().optional(),
  databases: z.array(z.object({ name: z.string().regex(NAME), bytes, tables: z.number().int().nonnegative() })).max(500),
  disk: z.object({ used_bytes: bytes, total_bytes: bytes.positive() }).nullable().optional(),
});

export type ReplicaReport = z.infer<typeof schema>;

/**
 * Replication errors can quote the failing statement or key value. Quoted
 * literals and long digit runs are masked so no row data is kept.
 */
export function sanitizeReportText(value: string): string {
  return value
    .replace(/'(?:[^'\\]|\\.)*'/g, "'…'")
    .replace(/"(?:[^"\\]|\\.)*"/g, '"…"')
    .replace(/\d{5,}/g, "#")
    .replace(/[\u0000-\u001f]/g, " ")
    .trim();
}

export function parseReplicaReport(body: unknown): { ok: true; report: ReplicaReport } | { ok: false; error: string } {
  const parsed = schema.safeParse(body);
  if (parsed.success) return { ok: true, report: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, error: `${issue?.path.join(".") || "report"}: ${issue?.message ?? "invalid"}` };
}

/** Constant-time comparison of a Bearer token with the configured one. */
export function tokenMatches(header: string | null, expected: string | undefined): boolean {
  if (!expected || !header) return false;
  const match = /^Bearer\s+(\S+)$/.exec(header.trim());
  if (!match) return false;
  const a = createHash("sha256").update(match[1] ?? "").digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export interface StoredReport {
  report: ReplicaReport;
  receivedAt: Date;
}

export type PairState = "healthy" | "lagging" | "broken" | "stale" | "waiting";
export type DatabaseState =
  | "matching"
  | "missing_on_replica"
  | "tables_missing"
  | "size_differs"
  | "not_replicated"
  | "master_unknown";

export interface DatabaseRow {
  name: string;
  masterBytes: number | null;
  replicaBytes: number | null;
  masterTables: number | null;
  replicaTables: number | null;
  state: DatabaseState;
}

export interface PairView {
  pair: string;
  state: PairState;
  reason: string;
  master: (StoredReport & { stale: boolean }) | null;
  replica: (StoredReport & { stale: boolean }) | null;
  /** Replica bytes / master bytes over replicated databases, 0–100+; null when either side is missing or stale. */
  volumePercent: number | null;
  databases: DatabaseRow[];
  hiddenSystemDatabases: number;
}

const isStale = (r: StoredReport, now: Date) => now.getTime() - r.receivedAt.getTime() > REPORT_STALE_SECONDS * 1000;

export function evaluatePair(pair: string, master: StoredReport | null, replica: StoredReport | null, now: Date): PairView {
  const m = master ? { ...master, stale: isStale(master, now) } : null;
  const r = replica ? { ...replica, stale: isStale(replica, now) } : null;

  let state: PairState;
  let reason: string;
  const repl = r?.report.replication;
  if (!r) [state, reason] = ["waiting", "ยังไม่มีรายงานจากฝั่ง replica"];
  else if (r.stale) [state, reason] = ["stale", "รายงานจากฝั่ง replica เก่ากว่า 5 นาที"];
  else if (!repl) [state, reason] = ["broken", "ไม่พบ replication connection ตามที่ตั้งไว้"];
  else if (!repl.io_running || !repl.sql_running)
    [state, reason] = ["broken", `${!repl.io_running ? "IO thread" : "SQL thread"} หยุดทำงาน${repl.last_errno ? ` (error ${repl.last_errno})` : ""}`];
  else if (repl.seconds_behind_master === null) [state, reason] = ["lagging", "ยังไม่ทราบค่าความล่าช้า"];
  else if (repl.seconds_behind_master > MAX_HEALTHY_LAG_SECONDS) [state, reason] = ["lagging", `ล่าช้า ${repl.seconds_behind_master} วินาที`];
  else [state, reason] = ["healthy", `ล่าช้า ${repl.seconds_behind_master} วินาที`];

  const filter = r?.report.replicated_databases ?? null;
  const replicated = (name: string) => !SYSTEM_DATABASES.has(name) && (filter === null || filter.includes(name));
  const masterDbs = new Map((m?.report.databases ?? []).map((d) => [d.name, d]));
  const replicaDbs = new Map((r?.report.databases ?? []).map((d) => [d.name, d]));
  const names = [...new Set([...masterDbs.keys(), ...replicaDbs.keys()])].sort();
  const masterUsable = m !== null && !m.stale;

  let hiddenSystemDatabases = 0;
  const databases: DatabaseRow[] = [];
  for (const name of names) {
    if (SYSTEM_DATABASES.has(name)) {
      hiddenSystemDatabases++;
      continue;
    }
    const md = masterDbs.get(name);
    const rd = replicaDbs.get(name);
    let dbState: DatabaseState;
    if (!replicated(name)) dbState = "not_replicated";
    else if (!masterUsable) dbState = "master_unknown";
    else if (md && !rd) dbState = "missing_on_replica";
    else if (!md) dbState = "not_replicated";
    else if (rd!.tables < md.tables) dbState = "tables_missing";
    else if (md.bytes > 0 && Math.abs(rd!.bytes - md.bytes) / md.bytes > SIZE_TOLERANCE) dbState = "size_differs";
    else dbState = "matching";
    databases.push({
      name,
      masterBytes: md?.bytes ?? null,
      replicaBytes: rd?.bytes ?? null,
      masterTables: md?.tables ?? null,
      replicaTables: rd?.tables ?? null,
      state: dbState,
    });
  }

  let volumePercent: number | null = null;
  if (masterUsable && r && !r.stale) {
    const counted = [...masterDbs.keys()].filter(replicated);
    const masterTotal = counted.reduce((s, n) => s + (masterDbs.get(n)?.bytes ?? 0), 0);
    const replicaTotal = counted.reduce((s, n) => s + (replicaDbs.get(n)?.bytes ?? 0), 0);
    if (masterTotal > 0) volumePercent = Math.round((replicaTotal / masterTotal) * 1000) / 10;
  }

  return { pair, state, reason, master: m, replica: r, volumePercent, databases, hiddenSystemDatabases };
}

/** Groups the stored reports by pair and evaluates each pair. */
export function evaluatePairs(reports: StoredReport[], now: Date): PairView[] {
  const pairs = [...new Set(reports.map((s) => s.report.pair))].sort();
  return pairs.map((pair) =>
    evaluatePair(
      pair,
      reports.find((s) => s.report.pair === pair && s.report.side === "master") ?? null,
      reports.find((s) => s.report.pair === pair && s.report.side === "replica") ?? null,
      now,
    ),
  );
}
