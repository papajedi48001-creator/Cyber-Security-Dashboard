import { PrismaClient } from "@prisma/client";
import { REPLICA_SOURCE, type ReplicaStore } from "../replica/service";
import { selectReplicaRow, type ReplicaCheck, type ReplicaState } from "../replica/status";

export class PrismaReplicaStore implements ReplicaStore {
  constructor(private readonly db: PrismaClient, private readonly name = REPLICA_SOURCE) {}

  async latest(): Promise<ReplicaCheck | null> {
    const row = await this.db.replicaCheck.findUnique({ where: { name: this.name } });
    if (!row) return null;
    const { name: _name, state, binlogReadFile, binlogReadPos, binlogExecFile, binlogExecPos, ...rest } = row;
    const binlog =
      binlogReadFile && binlogExecFile && binlogReadPos !== null && binlogExecPos !== null
        ? { readFile: binlogReadFile, readPos: Number(binlogReadPos), execFile: binlogExecFile, execPos: Number(binlogExecPos) }
        : null;
    return { ...rest, binlog, state: state as ReplicaState };
  }

  async save(check: ReplicaCheck): Promise<void> {
    const { binlog, ...fields } = check;
    const data = {
      ...fields,
      error: check.error?.slice(0, 255) ?? null,
      binlogReadFile: binlog?.readFile.slice(0, 64) ?? null,
      binlogReadPos: binlog ? BigInt(binlog.readPos) : null,
      binlogExecFile: binlog?.execFile.slice(0, 64) ?? null,
      binlogExecPos: binlog ? BigInt(binlog.execPos) : null,
    };
    await this.db.replicaCheck.upsert({ where: { name: this.name }, create: { name: this.name, ...data }, update: data });
  }
}

/**
 * Reads SHOW ALL REPLICAS STATUS with the monitor-only account and returns a
 * reader for one connection ("" is the unnamed default). A short connect
 * timeout keeps an unreachable replica from stalling the worker.
 */
export function replicaStatusReader(url: string) {
  const withTimeout = new URL(url);
  if (!withTimeout.searchParams.has("connect_timeout")) withTimeout.searchParams.set("connect_timeout", "5");
  if (!withTimeout.searchParams.has("connection_limit")) withTimeout.searchParams.set("connection_limit", "1");
  const client = new PrismaClient({ datasourceUrl: withTimeout.toString() });
  return (connection: string) => async (): Promise<Record<string, unknown> | null> => {
    try {
      const rows = await client.$queryRaw<Record<string, unknown>[]>`SHOW ALL REPLICAS STATUS`;
      return selectReplicaRow(rows, connection);
    } catch (error) {
      await client.$disconnect().catch(() => undefined);
      throw error;
    }
  };
}

/**
 * One read of SHOW ALL REPLICAS STATUS for a replica server added in settings (ADR 0018): connects,
 * reads, and always disconnects, so a removed or changed server leaves no open connection.
 */
export async function readReplicaStatusOnce(url: string, connection: string): Promise<Record<string, unknown> | null> {
  const withTimeout = new URL(url);
  withTimeout.searchParams.set("connect_timeout", "5");
  withTimeout.searchParams.set("connection_limit", "1");
  const client = new PrismaClient({ datasourceUrl: withTimeout.toString() });
  try {
    const rows = await client.$queryRaw<Record<string, unknown>[]>`SHOW ALL REPLICAS STATUS`;
    return selectReplicaRow(rows, connection);
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}
