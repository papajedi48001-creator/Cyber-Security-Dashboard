// Database replicas on GDCC: the Portal MariaDB (ADR 0009) and the HOSxP
// database (ADR 0010), as connections of one multi-source replica. A replica
// protects records; it is not high availability. Unknown, unreachable or old checks are
// never shown as healthy.

export type ReplicaState = "healthy" | "lagging" | "broken" | "unavailable";
export type ReplicaViewState = ReplicaState | "stale" | "not_configured";

export const MAX_HEALTHY_LAG_SECONDS = 300;
export const REPLICA_CHECK_STALE_MINUTES = 15;
const ERROR_LIMIT = 200;

/** Where the replica is in the primary's binary log: read up to (IO thread) and applied up to (SQL thread). */
export interface ReplicaBinlog {
  readFile: string;
  readPos: number;
  execFile: string;
  execPos: number;
}

export interface ReplicaObservation {
  state: ReplicaState;
  lagSeconds: number | null;
  ioRunning: boolean;
  sqlRunning: boolean;
  error: string | null;
  binlog: ReplicaBinlog | null;
}

export interface ReplicaCheck extends ReplicaObservation {
  /** When `binlog` was read; a check that cannot read one keeps the last known position and its time. */
  binlogAt: Date | null;
  consecutiveFailures: number;
  checkedAt: Date;
}

const field = (row: Record<string, unknown>, name: string) => row[`Slave_${name}`] ?? row[`Replica_${name}`];

function shorten(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, ERROR_LIMIT);
}

/** Error text safe to store and show: no connection URLs or credentials. */
export function sanitizeReplicaError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return shorten(raw.replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "<url>").replace(/\S+:\S+@\S+/g, "<credentials>")) || "ไม่ทราบสาเหตุ";
}

/**
 * Picks one connection's row from SHOW ALL REPLICAS STATUS. The unnamed default
 * connection has an empty name. A missing connection gives null, which
 * evaluates as unavailable, never healthy.
 */
export function selectReplicaRow(rows: Record<string, unknown>[], connection: string): Record<string, unknown> | null {
  return rows.find((row) => String(row.Connection_name ?? "") === connection) ?? null;
}

const position = (value: unknown): number | null => {
  if (typeof value === "bigint" || typeof value === "number") return Number(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
};

function readBinlog(row: Record<string, unknown>): ReplicaBinlog | null {
  const readFile = row.Master_Log_File;
  const execFile = row.Relay_Master_Log_File;
  const readPos = position(row.Read_Master_Log_Pos);
  const execPos = position(row.Exec_Master_Log_Pos);
  if (typeof readFile !== "string" || !readFile || typeof execFile !== "string" || !execFile || readPos === null || execPos === null)
    return null;
  return { readFile, readPos, execFile, execPos };
}

/** The sequence number in a binlog file name: "mysql-bin.001254" is 1254. */
export function binlogNumber(file: string): number | null {
  const match = /\.(\d+)$/.exec(file);
  return match ? Number(match[1]) : null;
}

function lagText(seconds: number): string {
  if (seconds < 60) return `${seconds} วินาที`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} นาที`;
  return `${Math.floor(seconds / 3600)} ชม. ${Math.floor((seconds % 3600) / 60)} นาที`;
}

const clock = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * One line for a replica tile: "binlog applied / read" plus lag or error. When the replica cannot be
 * checked it gives the last known position and when it was read, so old numbers never pass as current.
 */
export function replicaDetail(check: ReplicaCheck | null, state: ReplicaViewState): string {
  const binlog = check?.binlog;
  if (!check || !binlog) return "";
  const numbers = `binlog ${binlogNumber(binlog.execFile) ?? binlog.execFile} / ${binlogNumber(binlog.readFile) ?? binlog.readFile}`;
  if (state === "unavailable" || state === "stale" || state === "not_configured")
    return `ล่าสุดที่รู้ ${numbers}${check.binlogAt ? ` (${clock.format(check.binlogAt)})` : ""}`;
  if (state === "broken") return check.error ? `${numbers} · ${check.error}` : numbers;
  return check.lagSeconds === null ? numbers : `${numbers} · ล่าช้า ${lagText(check.lagSeconds)}`;
}

/** Evaluates one row of SHOW REPLICA STATUS; null means the server is not a replica. */
export function evaluateReplicaStatus(row: Record<string, unknown> | null): ReplicaObservation {
  if (!row)
    return { state: "unavailable", lagSeconds: null, ioRunning: false, sqlRunning: false, error: "เซิร์ฟเวอร์นี้ไม่ได้ตั้งค่าเป็น replica", binlog: null };
  const binlog = readBinlog(row);
  const ioRunning = field(row, "IO_Running") === "Yes";
  const sqlRunning = field(row, "SQL_Running") === "Yes";
  const lagRaw = row.Seconds_Behind_Master ?? row.Seconds_Behind_Primary;
  const lagSeconds = typeof lagRaw === "bigint" || typeof lagRaw === "number" ? Number(lagRaw) : null;
  const errorText = [row.Last_IO_Error, row.Last_SQL_Error].filter((e) => typeof e === "string" && e.trim()).join("; ");
  const error = errorText ? shorten(errorText) : null;
  if (!ioRunning || !sqlRunning)
    return { state: "broken", lagSeconds, ioRunning, sqlRunning, error: error ?? "replication thread หยุดทำงาน", binlog };
  if (lagSeconds === null || lagSeconds > MAX_HEALTHY_LAG_SECONDS) return { state: "lagging", lagSeconds, ioRunning, sqlRunning, error, binlog };
  return { state: "healthy", lagSeconds, ioRunning, sqlRunning, error, binlog };
}

export function replicaView(check: ReplicaCheck | null, configured: boolean, now: Date) {
  if (!configured) return { state: "not_configured" as ReplicaViewState, check, reason: "ยังไม่ได้ตั้งค่าการตรวจ replica" };
  if (!check || now.getTime() - check.checkedAt.getTime() > REPLICA_CHECK_STALE_MINUTES * 60_000)
    return { state: "stale" as ReplicaViewState, check, reason: `ไม่มีผลตรวจ replica ภายใน ${REPLICA_CHECK_STALE_MINUTES} นาที (worker อาจหยุดทำงาน)` };
  return { state: check.state as ReplicaViewState, check, reason: check.error ?? "" };
}
