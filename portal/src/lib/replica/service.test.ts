import { describe, expect, it } from "vitest";
import { createReplicaMonitor, HOSXP_LOCAL_REPLICA, HOSXP_REPLICA, InMemoryReplicaStore, PORTAL_REPLICA, replicaTargets } from "./service";

const NOW = new Date("2026-11-26T10:00:00Z");
const ok = { Slave_IO_Running: "Yes", Slave_SQL_Running: "Yes", Seconds_Behind_Master: 0 };
const broken = { Slave_IO_Running: "No", Slave_SQL_Running: "Yes", Seconds_Behind_Master: null, Last_IO_Error: "lost" };

function monitor(rows: (Record<string, unknown> | null | Error)[], target = PORTAL_REPLICA) {
  const store = new InMemoryReplicaStore();
  let i = 0;
  const m = createReplicaMonitor({
    target,
    fetchStatus: async () => {
      const row = rows[i++]!;
      if (row instanceof Error) throw row;
      return row;
    },
    store,
    clock: () => NOW,
  });
  return { m, store };
}

describe("replica monitor", () => {
  it("stores each check and resets failures when healthy", async () => {
    const { m, store } = monitor([broken, ok]);
    expect((await m.check()).check.consecutiveFailures).toBe(1);
    const { check, finding } = await m.check();
    expect(check).toMatchObject({ state: "healthy", consecutiveFailures: 0, checkedAt: NOW });
    expect(finding).toBeNull();
    expect(await store.latest()).toEqual(check);
  });

  it("raises a P3 finding only from the second consecutive bad check", async () => {
    const { m } = monitor([broken, new Error("connect ECONNREFUSED mysql://u:hunter2@h/"), broken]);
    expect((await m.check()).finding).toBeNull();
    const second = await m.check();
    expect(second.check).toMatchObject({ state: "unavailable", consecutiveFailures: 2 });
    expect(second.check.error).not.toContain("hunter2");
    expect(second.finding).toEqual({
      category: "replica_health",
      sourceName: "portal-db-replica",
      severity: "P3",
      title: expect.stringContaining("replica"),
      detectedAt: NOW,
    });
    expect((await m.check()).finding).not.toBeNull();
  });

  it("names the HOSxP replica in its finding", async () => {
    const { m } = monitor([broken, broken], HOSXP_REPLICA);
    await m.check();
    const { finding } = await m.check();
    expect(finding).toMatchObject({ sourceName: "hosxp-db-replica", title: expect.stringContaining("HOSxP") });
  });
});

describe("replicaTargets", () => {
  const gdcc = "mysql://portal-monitor:x@198.51.100.40:3306/";
  const local = "mysql://portal-monitor:y@198.51.100.52:3306/";

  it("always lists the Portal replica and adds HOSxP only when its connection is set", () => {
    expect(replicaTargets({ replicaConnections: { portalConnection: "" } })).toEqual([{ ...PORTAL_REPLICA, connection: "", monitorUrl: undefined }]);
    expect(replicaTargets({ replicaMonitorUrl: gdcc, replicaConnections: { portalConnection: "portal", hosxpConnection: "hosxp" } })).toEqual([
      { ...PORTAL_REPLICA, connection: "portal", monitorUrl: gdcc },
      { ...HOSXP_REPLICA, connection: "hosxp", monitorUrl: gdcc },
    ]);
  });

  it("adds the in-hospital HOSxP replica with its own monitor URL", () => {
    const targets = replicaTargets({
      replicaMonitorUrl: gdcc,
      replicaConnections: { portalConnection: "" },
      localReplica: { monitorUrl: local, connection: "hosxp" },
    });
    expect(targets).toEqual([
      { ...PORTAL_REPLICA, connection: "", monitorUrl: gdcc },
      { ...HOSXP_LOCAL_REPLICA, connection: "hosxp", monitorUrl: local },
    ]);
  });
});

describe("replica sites", () => {
  it("names where each replica lives", () => {
    expect(PORTAL_REPLICA.site).toBe("ที่ GDCC");
    expect(HOSXP_REPLICA.site).toBe("ที่ GDCC");
    expect(HOSXP_LOCAL_REPLICA.site).toBe("ในโรงพยาบาล");
    expect(HOSXP_LOCAL_REPLICA.source).not.toBe(HOSXP_REPLICA.source);
  });

  it("titles the in-hospital replica's finding by its site, not GDCC", async () => {
    const { m } = monitor([broken, broken], HOSXP_LOCAL_REPLICA);
    await m.check();
    const { finding } = await m.check();
    expect(finding).toMatchObject({ sourceName: "hosxp-local-replica", title: "replica ฐานข้อมูล HOSxP ในโรงพยาบาล หยุดทำงาน" });
  });
});
