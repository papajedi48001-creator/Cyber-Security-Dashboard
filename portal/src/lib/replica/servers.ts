// MariaDB replica servers the Portal checks itself (pull), added from System
// Settings › เครื่อง replica (ADR 0018). Each one is read with a monitor-only
// account (SLAVE MONITOR) through SHOW ALL REPLICAS STATUS; no table data is read.
// The password is encrypted with SETTINGS_ENCRYPTION_KEY and never shown again.

import { randomUUID } from "node:crypto";
import type { AuditLog } from "../audit";
import { requirePermission, type Principal } from "../auth/authorize";
import type { SecretBox } from "../settings/secrets";

export interface ReplicaServerRecord {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  secretEnc: string;
  /** Replication connection name; "" is the unnamed default connection. */
  connection: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export interface ReplicaServerStore {
  list(): Promise<ReplicaServerRecord[]>;
  get(id: string): Promise<ReplicaServerRecord | null>;
  put(record: ReplicaServerRecord): Promise<void>;
}

export interface ReplicaServerInput {
  name: string;
  host: string;
  port: string;
  username: string;
  /** Blank on an edit keeps the stored password. */
  secret?: string;
  connection: string;
}

export type ReplicaServerView = Omit<ReplicaServerRecord, "secretEnc"> & { secretSet: boolean };

/** What the worker needs to check one server: never shown or logged (the URL holds the password). */
export interface ReplicaServerTarget {
  id: string;
  source: string;
  subject: string;
  url: string;
  connection: string;
}

export class ReplicaServerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplicaServerError";
  }
}

/** Stored check name and incident source for a server. */
export const replicaServerSource = (id: string) => `replica-server:${id}`;

const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const USERNAME = /^[A-Za-z0-9_.@-]{1,80}$/;
const CONNECTION = /^[A-Za-z0-9_-]{0,64}$/;

function validate(input: ReplicaServerInput) {
  const name = input.name.trim();
  if (!name || name.length > 64) throw new ReplicaServerError("ชื่อต้องมี 1-64 ตัวอักษร");
  const host = input.host.trim();
  if (!HOST.test(host)) throw new ReplicaServerError("ที่อยู่เครื่องต้องเป็น IP หรือชื่อเครื่อง (ตัวอักษร ตัวเลข . และ - เท่านั้น)");
  const port = Number(input.port.trim() || "3306");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ReplicaServerError("พอร์ตต้องเป็นตัวเลข 1-65535");
  const username = input.username.trim();
  if (!USERNAME.test(username)) throw new ReplicaServerError("ต้องระบุบัญชี monitor (ตัวอักษร ตัวเลข _ . @ -)");
  const connection = input.connection.trim();
  if (!CONNECTION.test(connection)) throw new ReplicaServerError("ชื่อ connection ใช้ได้เฉพาะตัวอักษร ตัวเลข _ และ -");
  return { name, host, port, username, connection };
}

function toTarget(s: ReplicaServerRecord, box: SecretBox): ReplicaServerTarget {
  const url = new URL("mysql://localhost/");
  url.hostname = s.host;
  url.port = String(s.port);
  url.username = encodeURIComponent(s.username);
  url.password = encodeURIComponent(box.decrypt(s.secretEnc));
  return { id: s.id, source: replicaServerSource(s.id), subject: s.name, url: url.toString(), connection: s.connection };
}

export function createReplicaServerSettings(deps: {
  store: ReplicaServerStore;
  audit: AuditLog;
  /** Null when SETTINGS_ENCRYPTION_KEY is not set: servers cannot be saved or checked. */
  box: SecretBox | null;
  clock?: () => Date;
  newId?: () => string;
}) {
  const clock = deps.clock ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID().replace(/-/g, "").slice(0, 24));
  const actorOf = (actor: Principal & { username: string }) => ({ id: actor.id, label: actor.username });

  function requireBox(): SecretBox {
    if (!deps.box) throw new ReplicaServerError("ยังไม่ได้ตั้งค่า SETTINGS_ENCRYPTION_KEY จึงบันทึกรหัสไม่ได้");
    return deps.box;
  }

  async function assertUniqueName(name: string, exceptId?: string) {
    const clash = (await deps.store.list()).find((s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new ReplicaServerError("มีเครื่องชื่อนี้อยู่แล้ว");
  }

  async function existing(id: string) {
    const record = await deps.store.get(id);
    if (!record) throw new ReplicaServerError("ไม่พบเครื่องนี้");
    return record;
  }

  return {
    encryptionReady: deps.box !== null,

    async list(actor: Principal): Promise<ReplicaServerView[]> {
      requirePermission(actor, "config.manage");
      return (await deps.store.list()).map(({ secretEnc, ...rest }) => ({ ...rest, secretSet: Boolean(secretEnc) }));
    },

    /** Servers shown on the MariaDB Replica page: names and addresses only. */
    async listForDisplay(): Promise<Omit<ReplicaServerView, "secretSet" | "updatedBy">[]> {
      return (await deps.store.list()).filter((s) => s.enabled).map(({ secretEnc: _s, updatedBy: _u, ...rest }) => rest);
    },

    async add(actor: Principal & { username: string }, input: ReplicaServerInput, correlationId: string): Promise<string> {
      requirePermission(actor, "config.manage");
      const box = requireBox();
      const fields = validate(input);
      if (!input.secret) throw new ReplicaServerError("ต้องระบุรหัสผ่านของบัญชี monitor");
      await assertUniqueName(fields.name);
      const now = clock();
      const id = newId();
      await deps.store.put({ id, ...fields, secretEnc: box.encrypt(input.secret), enabled: true, createdAt: now, updatedAt: now, updatedBy: actor.id });
      await deps.audit.append({
        actor: actorOf(actor),
        action: "replica_server.added",
        target: { type: "ReplicaServer", id },
        metadata: { name: fields.name, host: fields.host, port: fields.port, connection: fields.connection },
        correlationId,
      });
      return id;
    },

    async update(actor: Principal & { username: string }, id: string, input: ReplicaServerInput, correlationId: string) {
      requirePermission(actor, "config.manage");
      const box = requireBox();
      const previous = await existing(id);
      const fields = validate(input);
      await assertUniqueName(fields.name, id);
      const changed = (["name", "host", "port", "username", "connection"] as const).filter((k) => previous[k] !== fields[k]).map(String);
      if (input.secret) changed.push("credential");
      if (changed.length === 0) return;
      await deps.store.put({
        ...previous,
        ...fields,
        secretEnc: input.secret ? box.encrypt(input.secret) : previous.secretEnc,
        updatedAt: clock(),
        updatedBy: actor.id,
      });
      await deps.audit.append({ actor: actorOf(actor), action: "replica_server.changed", target: { type: "ReplicaServer", id }, metadata: { changed }, correlationId });
    },

    async setEnabled(actor: Principal & { username: string }, id: string, enabled: boolean, correlationId: string) {
      requirePermission(actor, "config.manage");
      const previous = await existing(id);
      if (previous.enabled === enabled) return;
      await deps.store.put({ ...previous, enabled, updatedAt: clock(), updatedBy: actor.id });
      await deps.audit.append({
        actor: actorOf(actor),
        action: enabled ? "replica_server.enabled" : "replica_server.disabled",
        target: { type: "ReplicaServer", id },
        correlationId,
      });
    },

    /** Enabled servers with their monitor URLs, for the worker only. Nothing is checked without the key. */
    async enabledTargets(): Promise<ReplicaServerTarget[]> {
      if (!deps.box) return [];
      const box = deps.box;
      return (await deps.store.list()).filter((s) => s.enabled).map((s) => toTarget(s, box));
    },

    /** One server's monitor URL for "ทดสอบการเชื่อมต่อ" in settings, enabled or not. */
    async target(actor: Principal, id: string): Promise<ReplicaServerTarget> {
      requirePermission(actor, "config.manage");
      return toTarget(await existing(id), requireBox());
    },
  };
}

export type ReplicaServerSettings = ReturnType<typeof createReplicaServerSettings>;

/** Test and development store. */
export class InMemoryReplicaServerStore implements ReplicaServerStore {
  readonly rows = new Map<string, ReplicaServerRecord>();
  async list() {
    return [...this.rows.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async put(record: ReplicaServerRecord) {
    this.rows.set(record.id, { ...record });
  }
}
