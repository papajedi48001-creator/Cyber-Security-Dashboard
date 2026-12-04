// Checks each replication connection on the GDCC replica (Portal, ADR 0009;
// HOSxP, ADR 0010) and on the in-hospital HOSxP replica (ADR 0012) with a monitor-only account and keeps the latest result. Two consecutive bad checks produce a P3 finding; the
// incident service deduplicates while an incident is active.

import { evaluateReplicaStatus, sanitizeReplicaError, type ReplicaCheck, type ReplicaObservation } from "./status";

export const REPLICA_INCIDENT_AFTER_CHECKS = 2;

/** One monitored replication connection: its stored check name and incident source, what it copies, and where the replica runs. */
export interface ReplicaTarget {
  source: string;
  subject: string;
  site: string;
}

export const PORTAL_REPLICA: ReplicaTarget = { source: "portal-db-replica", subject: "ฐานข้อมูล Portal", site: "ที่ GDCC" };
export const HOSXP_REPLICA: ReplicaTarget = { source: "hosxp-db-replica", subject: "ฐานข้อมูล HOSxP", site: "ที่ GDCC" };
export const HOSXP_LOCAL_REPLICA: ReplicaTarget = { source: "hosxp-local-replica", subject: "ฐานข้อมูล HOSxP", site: "ในโรงพยาบาล" };
export const REPLICA_SOURCE = PORTAL_REPLICA.source;

/**
 * The Portal replica is always listed (so an unset monitor shows "not configured"); the GDCC HOSxP
 * connection only when set; the in-hospital HOSxP replica only when its own monitor URL is set.
 */
export function replicaTargets(config: {
  replicaMonitorUrl?: string;
  replicaConnections: { portalConnection: string; hosxpConnection?: string };
  localReplica?: { monitorUrl: string; connection: string };
}) {
  const { replicaMonitorUrl: monitorUrl, replicaConnections: connections, localReplica } = config;
  const targets: (ReplicaTarget & { connection: string; monitorUrl?: string })[] = [
    { ...PORTAL_REPLICA, connection: connections.portalConnection, monitorUrl },
  ];
  if (connections.hosxpConnection !== undefined) targets.push({ ...HOSXP_REPLICA, connection: connections.hosxpConnection, monitorUrl });
  if (localReplica) targets.push({ ...HOSXP_LOCAL_REPLICA, connection: localReplica.connection, monitorUrl: localReplica.monitorUrl });
  return targets;
}

export interface ReplicaStore {
  latest(): Promise<ReplicaCheck | null>;
  save(check: ReplicaCheck): Promise<void>;
}

export interface ReplicaFinding {
  category: "replica_health";
  sourceName: string;
  severity: "P3";
  title: string;
  detectedAt: Date;
}

const TITLES: Record<Exclude<ReplicaObservation["state"], "healthy">, (where: string) => string> = {
  lagging: (where) => `replica ${where} ล่าช้า`,
  broken: (where) => `replica ${where} หยุดทำงาน`,
  unavailable: (where) => `เชื่อมต่อ replica ${where} ไม่ได้`,
};

export function createReplicaMonitor({
  target = PORTAL_REPLICA,
  fetchStatus,
  store,
  clock = () => new Date(),
}: {
  target?: ReplicaTarget;
  fetchStatus: () => Promise<Record<string, unknown> | null>;
  store: ReplicaStore;
  clock?: () => Date;
}) {
  return {
    async check(): Promise<{ check: ReplicaCheck; finding: ReplicaFinding | null }> {
      let observation: ReplicaObservation;
      try {
        observation = evaluateReplicaStatus(await fetchStatus());
      } catch (error) {
        observation = { state: "unavailable", lagSeconds: null, ioRunning: false, sqlRunning: false, error: sanitizeReplicaError(error) };
      }
      const previous = await store.latest();
      const checkedAt = clock();
      const consecutiveFailures = observation.state === "healthy" ? 0 : (previous?.consecutiveFailures ?? 0) + 1;
      const check: ReplicaCheck = { ...observation, consecutiveFailures, checkedAt };
      await store.save(check);
      const finding =
        observation.state !== "healthy" && consecutiveFailures >= REPLICA_INCIDENT_AFTER_CHECKS
          ? { category: "replica_health" as const, sourceName: target.source, severity: "P3" as const, title: TITLES[observation.state](`${target.subject} ${target.site}`), detectedAt: checkedAt }
          : null;
      return { check, finding };
    },
  };
}

export type ReplicaMonitor = ReturnType<typeof createReplicaMonitor>;

export class InMemoryReplicaStore implements ReplicaStore {
  private current: ReplicaCheck | null = null;
  async latest() {
    return this.current;
  }
  async save(check: ReplicaCheck) {
    this.current = check;
  }
}
