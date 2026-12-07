// Latest stored check for each enabled replica server added in System Settings (ADR 0018),
// for the MariaDB Replica page and the overview tile. Old or missing checks show as stale.

import { prisma } from "../db/client";
import { PrismaReplicaStore } from "../db/replica-store";
import { getServices } from "../server/context";
import { replicaServerSource } from "./servers";
import { replicaView, type ReplicaCheck, type ReplicaViewState } from "./status";

export interface ServerStatus {
  id: string;
  name: string;
  host: string;
  port: number;
  connection: string;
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

