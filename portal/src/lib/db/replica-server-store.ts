import type { PrismaClient } from "@prisma/client";
import type { ReplicaServerRecord, ReplicaServerStore } from "../replica/servers";

export class PrismaReplicaServerStore implements ReplicaServerStore {
  constructor(private readonly db: PrismaClient) {}

  list(): Promise<ReplicaServerRecord[]> {
    return this.db.replicaServer.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  }

  get(id: string): Promise<ReplicaServerRecord | null> {
    return this.db.replicaServer.findUnique({ where: { id } });
  }

  async put(record: ReplicaServerRecord) {
    await this.db.replicaServer.upsert({ where: { id: record.id }, update: record, create: record });
  }
}
