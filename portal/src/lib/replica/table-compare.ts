// Table comparison between a master and its replica (ADR 0019): for tables an
// administrator picks, the worker counts rows (COUNT(*)) and reads the largest
// auto-increment key on both sides, on a schedule. Only these numbers are
// stored; no row data is read into the Portal. Keys that are not auto-increment
// (for example a patient number) are never read, so they cannot be stored.

import { randomUUID } from "node:crypto";
import type { AuditLog } from "../audit";
import { requirePermission, type Principal } from "../auth/authorize";
import type { SecretBox } from "../settings/secrets";
import { applySavedOrder } from "../ui/board-order";

export const MAX_TABLES = 50;
export const STATEMENT_SECONDS = 60;
const IDENT = /^[A-Za-z0-9_$]{1,64}$/;
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const USERNAME = /^[A-Za-z0-9_.@-]{1,80}$/;

export class TableCompareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TableCompareError";
  }
}

export interface TableRef {
  database: string;
  table: string;
}

export const tableKey = (t: TableRef) => `${t.database}.${t.table}`;

/** One "db.table" per line or comma. Names are plain identifiers only, so they can be quoted safely. */
export function parseTables(text: string): TableRef[] {
  const seen = new Set<string>();
  const tables: TableRef[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const entry = raw.trim();
    if (!entry) continue;
    const parts = entry.split(".");
    if (parts.length !== 2 || !IDENT.test(parts[0]!) || !IDENT.test(parts[1]!))
      throw new TableCompareError(`"${entry.slice(0, 80)}" ต้องเป็น ฐานข้อมูล.ตาราง (ตัวอักษร ตัวเลข _ $ เท่านั้น)`);
    const ref = { database: parts[0]!, table: parts[1]! };
    if (seen.has(tableKey(ref))) continue;
    seen.add(tableKey(ref));
    tables.push(ref);
  }
  if (tables.length === 0) throw new TableCompareError("ต้องเลือกอย่างน้อย 1 ตาราง");
  if (tables.length > MAX_TABLES) throw new TableCompareError(`เลือกได้ไม่เกิน ${MAX_TABLES} ตาราง`);
  return tables;
}

const quote = (name: string) => {
  if (!IDENT.test(name)) throw new TableCompareError("ชื่อไม่ถูกต้อง");
  return `\`${name}\``;
};

/** COUNT(*) and, for an auto-increment key only, MAX(key). The session caps each statement at STATEMENT_SECONDS. */
export function countSql(table: TableRef, autoIncrementKey: string | null): string {
  const max = autoIncrementKey ? `, MAX(${quote(autoIncrementKey)}) AS k` : "";
  return `SELECT COUNT(*) AS n${max} FROM ${quote(table.database)}.${quote(table.table)}`;
}

export interface SideResult {
  rows: number | null;
  maxKey: number | null;
  error: string | null;
}

export interface TableResult {
  master: SideResult;
  replica: SideResult;
  checkedAt: Date;
}

export type TableState = "match" | "behind" | "mismatch" | "error" | "stale";

/** A result older than two intervals plus five minutes is stale: never shown as a match. */
export function evaluateTable(result: TableResult | null, intervalMinutes: number, now: Date): { state: TableState; difference: number | null } {
  if (!result || now.getTime() - result.checkedAt.getTime() > (2 * intervalMinutes + 5) * 60_000) return { state: "stale", difference: null };
  const { master, replica } = result;
  if (master.error || replica.error || master.rows === null || replica.rows === null) return { state: "error", difference: null };
  const difference = replica.rows - master.rows;
  const keysKnown = master.maxKey !== null && replica.maxKey !== null;
  if (difference === 0 && (!keysKnown || master.maxKey === replica.maxKey)) return { state: "match", difference };
  if (difference < 0 && (!keysKnown || replica.maxKey! <= master.maxKey!)) return { state: "behind", difference };
  return { state: "mismatch", difference };
}

export function isDue(lastRunAt: Date | null, intervalMinutes: number, now: Date): boolean {
  return !lastRunAt || now.getTime() - lastRunAt.getTime() >= intervalMinutes * 60_000;
}

export interface TableComparePairRecord {
  id: string;
  name: string;
  masterHost: string;
  masterPort: number;
  masterUser: string;
  masterSecretEnc: string;
  replicaHost: string;
  replicaPort: number;
  replicaUser: string;
  replicaSecretEnc: string;
  /** "db.table" per line. */
  tables: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: Date | null;
  /** Place among the pairs, set by an administrator; ties fall back to the time added. */
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export interface TableCompareStore {
  list(): Promise<TableComparePairRecord[]>;
  get(id: string): Promise<TableComparePairRecord | null>;
  /** Saves everything except the place of a pair that already exists; only setOrder moves pairs. */
  put(record: TableComparePairRecord): Promise<void>;
  setOrder(ids: string[]): Promise<void>;
}

export interface TableCompareInput {
  name: string;
  masterHost: string;
  masterPort: string;
  masterUser: string;
  masterSecret?: string;
  replicaHost: string;
  replicaPort: string;
  replicaUser: string;
  replicaSecret?: string;
  tables: string;
  intervalMinutes: string;
}

export type TableComparePairView = Omit<TableComparePairRecord, "masterSecretEnc" | "replicaSecretEnc" | "tables"> & { tables: TableRef[] };

export interface TableCompareJob {
  id: string;
  name: string;
  masterUrl: string;
  replicaUrl: string;
  tables: TableRef[];
}

function endpoint(label: string, host: string, port: string, user: string) {
  const h = host.trim();
  if (!HOST.test(h)) throw new TableCompareError(`ที่อยู่เครื่อง${label}ต้องเป็น IP หรือชื่อเครื่อง`);
  const p = Number(port.trim() || "3306");
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new TableCompareError(`พอร์ตของเครื่อง${label}ต้องเป็นตัวเลข 1-65535`);
  const u = user.trim();
  if (!USERNAME.test(u)) throw new TableCompareError(`ต้องระบุบัญชีของเครื่อง${label}`);
  return { host: h, port: p, user: u };
}

function validate(input: TableCompareInput) {
  const name = input.name.trim();
  if (!name || name.length > 64) throw new TableCompareError("ชื่อต้องมี 1-64 ตัวอักษร");
  const master = endpoint(" master ", input.masterHost, input.masterPort, input.masterUser);
  const replica = endpoint(" replica ", input.replicaHost, input.replicaPort, input.replicaUser);
  const tables = parseTables(input.tables);
  const intervalMinutes = Number(input.intervalMinutes);
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < 15 || intervalMinutes > 1440)
    throw new TableCompareError("รอบการตรวจต้องเป็น 15-1440 นาที");
  return {
    name,
    masterHost: master.host,
    masterPort: master.port,
    masterUser: master.user,
    replicaHost: replica.host,
    replicaPort: replica.port,
    replicaUser: replica.user,
    tables: tables.map(tableKey).join("\n"),
    intervalMinutes,
  };
}

function mysqlUrl(host: string, port: number, user: string, password: string): string {
  const url = new URL("mysql://localhost/");
  url.hostname = host;
  url.port = String(port);
  url.username = encodeURIComponent(user);
  url.password = encodeURIComponent(password);
  return url.toString();
}

export function createTableCompareSettings(deps: {
  store: TableCompareStore;
  audit: AuditLog;
  /** Null when SETTINGS_ENCRYPTION_KEY is not set: pairs cannot be saved or run. */
  box: SecretBox | null;
  clock?: () => Date;
  newId?: () => string;
}) {
  const clock = deps.clock ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID().replace(/-/g, "").slice(0, 24));
  const actorOf = (actor: Principal & { username: string }) => ({ id: actor.id, label: actor.username });
  const requireBox = () => {
    if (!deps.box) throw new TableCompareError("ยังไม่ได้ตั้งค่า SETTINGS_ENCRYPTION_KEY จึงบันทึกรหัสไม่ได้");
    return deps.box;
  };
  const existing = async (id: string) => {
    const record = await deps.store.get(id);
    if (!record) throw new TableCompareError("ไม่พบคู่เทียบนี้");
    return record;
  };
  const assertUniqueName = async (name: string, exceptId?: string) => {
    if ((await deps.store.list()).some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase()))
      throw new TableCompareError("มีคู่เทียบชื่อนี้อยู่แล้ว");
  };
  const view = ({ masterSecretEnc: _m, replicaSecretEnc: _r, tables, ...rest }: TableComparePairRecord): TableComparePairView => ({
    ...rest,
    tables: parseTables(tables),
  });

  return {
    encryptionReady: deps.box !== null,

    async list(actor: Principal): Promise<TableComparePairView[]> {
      requirePermission(actor, "config.manage");
      return (await deps.store.list()).map(view);
    },

    /** Enabled pairs for the MariaDB Replica page: names, hosts and tables only. */
    async listForDisplay(): Promise<TableComparePairView[]> {
      return (await deps.store.list()).filter((p) => p.enabled).map(view);
    },

    async add(actor: Principal & { username: string }, input: TableCompareInput, correlationId: string): Promise<string> {
      requirePermission(actor, "config.manage");
      const box = requireBox();
      const fields = validate(input);
      if (!input.masterSecret || !input.replicaSecret) throw new TableCompareError("ต้องระบุรหัสผ่านของทั้งสองเครื่อง");
      await assertUniqueName(fields.name);
      const now = clock();
      const id = newId();
      await deps.store.put({
        id,
        ...fields,
        masterSecretEnc: box.encrypt(input.masterSecret),
        replicaSecretEnc: box.encrypt(input.replicaSecret),
        enabled: true,
        lastRunAt: null,
        sortOrder: Math.max(0, ...(await deps.store.list()).map((p) => p.sortOrder)) + 1,
        createdAt: now,
        updatedAt: now,
        updatedBy: actor.id,
      });
      await deps.audit.append({
        actor: actorOf(actor),
        action: "table_compare.added",
        target: { type: "TableComparePair", id },
        metadata: { name: fields.name, tables: fields.tables.split("\n"), intervalMinutes: fields.intervalMinutes },
        correlationId,
      });
      return id;
    },

    async update(actor: Principal & { username: string }, id: string, input: TableCompareInput, correlationId: string) {
      requirePermission(actor, "config.manage");
      const box = requireBox();
      const previous = await existing(id);
      const fields = validate(input);
      await assertUniqueName(fields.name, id);
      const changed = (Object.keys(fields) as (keyof typeof fields)[]).filter((k) => previous[k] !== fields[k]).map(String);
      if (input.masterSecret) changed.push("master_credential");
      if (input.replicaSecret) changed.push("replica_credential");
      if (changed.length === 0) return;
      await deps.store.put({
        ...previous,
        ...fields,
        masterSecretEnc: input.masterSecret ? box.encrypt(input.masterSecret) : previous.masterSecretEnc,
        replicaSecretEnc: input.replicaSecret ? box.encrypt(input.replicaSecret) : previous.replicaSecretEnc,
        lastRunAt: null,
        updatedAt: clock(),
        updatedBy: actor.id,
      });
      await deps.audit.append({ actor: actorOf(actor), action: "table_compare.changed", target: { type: "TableComparePair", id }, metadata: { changed }, correlationId });
    },

    /** Sets the order used in settings and on the MariaDB Replica page. Pairs not named keep their order, after the named ones. */
    async reorder(actor: Principal & { username: string }, ids: string[], correlationId: string) {
      requirePermission(actor, "config.manage");
      const pairs = await deps.store.list();
      const current = pairs.map((p) => p.id);
      const next = applySavedOrder(current, ids);
      if (next.every((id, i) => id === current[i])) return;
      await deps.store.setOrder(next);
      const names = new Map(pairs.map((p) => [p.id, p.name]));
      await deps.audit.append({
        actor: actorOf(actor),
        action: "table_compare.reordered",
        target: { type: "TableComparePair", id: next[0]! },
        metadata: { order: next.map((id) => names.get(id)!) },
        correlationId,
      });
    },

    async setEnabled(actor: Principal & { username: string }, id: string, enabled: boolean, correlationId: string) {
      requirePermission(actor, "config.manage");
      const previous = await existing(id);
      if (previous.enabled === enabled) return;
      await deps.store.put({ ...previous, enabled, lastRunAt: null, updatedAt: clock(), updatedBy: actor.id });
      await deps.audit.append({
        actor: actorOf(actor),
        action: enabled ? "table_compare.enabled" : "table_compare.disabled",
        target: { type: "TableComparePair", id },
        correlationId,
      });
    },

    /** Enabled pairs whose interval has passed, with both connection URLs; for the worker only. */
    async duePairs(now: Date): Promise<TableCompareJob[]> {
      if (!deps.box) return [];
      const box = deps.box;
      return (await deps.store.list())
        .filter((p) => p.enabled && isDue(p.lastRunAt, p.intervalMinutes, now))
        .map((p) => ({
          id: p.id,
          name: p.name,
          masterUrl: mysqlUrl(p.masterHost, p.masterPort, p.masterUser, box.decrypt(p.masterSecretEnc)),
          replicaUrl: mysqlUrl(p.replicaHost, p.replicaPort, p.replicaUser, box.decrypt(p.replicaSecretEnc)),
          tables: parseTables(p.tables),
        }));
    },

    async markRun(id: string, at: Date) {
      const previous = await deps.store.get(id);
      if (previous) await deps.store.put({ ...previous, lastRunAt: at });
    },
  };
}

export type TableCompareSettings = ReturnType<typeof createTableCompareSettings>;

export class InMemoryTableCompareStore implements TableCompareStore {
  readonly rows = new Map<string, TableComparePairRecord>();
  async list() {
    return [...this.rows.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async put(record: TableComparePairRecord) {
    this.rows.set(record.id, { ...record, sortOrder: this.rows.get(record.id)?.sortOrder ?? record.sortOrder });
  }
  async setOrder(ids: string[]) {
    ids.forEach((id, i) => {
      const row = this.rows.get(id);
      if (row) this.rows.set(id, { ...row, sortOrder: i + 1 });
    });
  }
}

/** One open connection to a master or replica, as the comparison uses it. */
export interface SqlSession {
  autoIncrementKey(table: TableRef): Promise<string | null>;
  count(table: TableRef, key: string | null): Promise<{ rows: number; maxKey: number | null }>;
  close(): Promise<void>;
}

function safeMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "<url>")
      .replace(/\S+:\S+@\S+/g, "<credentials>")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "ไม่ทราบสาเหตุ"
  );
}

/**
 * Runs one pair: for each table, reads the master's auto-increment key (if any), then counts on
 * both sides at the same time so the two numbers are as close in time as possible.
 */
const EXPLAINED: { test: RegExp; text: string }[] = [
  { test: /\b1142\b|command denied/i, text: "บัญชีไม่มีสิทธิ์ SELECT ตารางนี้ ต้อง GRANT เพิ่มบนเครื่องนี้" },
  { test: /\b1045\b|Authentication failed|Access denied for user/i, text: "เข้าระบบไม่ได้ ตรวจชื่อบัญชี รหัสผ่าน ที่อยู่และพอร์ต และ IP ที่ผูกกับบัญชี" },
  { test: /\b1146\b|doesn't exist/i, text: "ไม่พบตารางนี้" },
  { test: /\b1969\b|max_statement_time|interrupted/i, text: "นับนานเกิน 60 วินาที ระบบหยุดเองเพื่อไม่ให้เครื่องทำงานหนัก" },
  { test: /Can't reach database server|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|P1001|timed out/i, text: "เชื่อมต่อเครื่องไม่ได้ ตรวจที่อยู่ พอร์ต tunnel และ firewall" },
];

const explain = (error: string) => EXPLAINED.find((e) => e.test.test(error))?.text ?? error;

/** One readable line per failed side, e.g. "Replica: บัญชีไม่มีสิทธิ์ SELECT ...", or null when neither failed. */
export function describeCompareError(result: TableResult): string | null {
  const parts = [
    result.master.error ? `Master: ${explain(result.master.error)}` : null,
    result.replica.error ? `Replica: ${explain(result.replica.error)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export async function runComparison(
  job: TableCompareJob,
  open: (url: string) => Promise<SqlSession>,
  clock: () => Date = () => new Date(),
): Promise<{ table: TableRef; result: TableResult }[]> {
  const connect = async (url: string) => {
    try {
      return { session: await open(url), error: null };
    } catch (error) {
      return { session: null, error: safeMessage(error) };
    }
  };
  const [master, replica] = await Promise.all([connect(job.masterUrl), connect(job.replicaUrl)]);
  const side = async (conn: typeof master, table: TableRef, key: string | null): Promise<SideResult> => {
    if (!conn.session) return { rows: null, maxKey: null, error: conn.error };
    try {
      const { rows, maxKey } = await conn.session.count(table, key);
      return { rows, maxKey, error: null };
    } catch (error) {
      return { rows: null, maxKey: null, error: safeMessage(error) };
    }
  };
  const results: { table: TableRef; result: TableResult }[] = [];
  try {
    for (const table of job.tables) {
      let key: string | null = null;
      if (master.session) key = await master.session.autoIncrementKey(table).catch(() => null);
      const [m, r] = await Promise.all([side(master, table, key), side(replica, table, key)]);
      results.push({ table, result: { master: m, replica: r, checkedAt: clock() } });
    }
  } finally {
    await Promise.all([master.session?.close().catch(() => undefined), replica.session?.close().catch(() => undefined)]);
  }
  return results;
}
