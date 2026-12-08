// Latest stored check for each enabled replica server added in System Settings (ADR 0018),
// for the MariaDB Replica page and the overview tile. Old or missing checks show as stale.

import { prisma } from "../db/client";
import { PrismaReplicaStore } from "../db/replica-store";
import { getServices } from "../server/context";
import { replicaServerSource } from "./servers";
import { evaluateTable, tableKey, type TableComparePairView, type TableResult, type TableState } from "./table-compare";
import { replicaView, type ReplicaCheck, type ReplicaViewState } from "./status";

export interface ServerStatus {
  id: string;
  name: string;
  host: string;
  port: number;
  connection: string;
  /** Shown instead of host:port, e.g. for the GDCC replica that the Portal reaches through a tunnel. */
  location?: string;
  view: { state: ReplicaViewState; check: ReplicaCheck | null; reason: string };
}

/** Latest stored check for each enabled server added in System Settings (ADR 0018). */
export async function loadServerStatuses(now: Date): Promise<ServerStatus[]> {
  const servers = await getServices().replicaServers.listForDisplay();
  return Promise.all(
    servers.map(async (s) => ({
      id: s.id,
      name: s.name,
      host: s.host,
      port: s.port,
      connection: s.connection,
      view: replicaView(await new PrismaReplicaStore(prisma, replicaServerSource(s.id)).latest(), true, now),
    })),
  );
}

/**
 * The GDCC replica connections checked from the env-configured monitor (ADR 0009, ADR 0010),
 * shaped like a settings server so the MariaDB Replica page shows them first. Unset shows "not configured".
 */
export async function loadGdccStatuses(now: Date): Promise<ServerStatus[]> {
  return Promise.all(
    getServices().replicas.map(async (target) => ({
      id: target.source,
      name: `GDCC Replica · ${target.subject}`,
      host: "",
      port: 0,
      connection: target.connection,
      location: "GDCC (ผ่าน tunnel)",
      view: replicaView(target.configured ? await target.store.latest() : null, target.configured, now),
    })),
  );
}

export interface TableComparison {
  pair: TableComparePairView;
  tables: { table: string; result: TableResult | null; state: TableState; difference: number | null }[];
}

/** Latest numbers for each table of each enabled comparison pair (ADR 0019); missing or old shows as stale. */
export async function loadTableComparisons(now: Date): Promise<TableComparison[]> {
  const { tableCompare, tableCompareResults } = getServices();
  const pairs = await tableCompare.listForDisplay();
  return Promise.all(
    pairs.map(async (pair) => {
      const stored = await tableCompareResults.forPair(pair.id);
      return {
        pair,
        tables: pair.tables.map((t) => {
          const result = stored.get(tableKey(t)) ?? null;
          return { table: tableKey(t), result, ...evaluateTable(result, pair.intervalMinutes, now) };
        }),
      };
    }),
  );
}
