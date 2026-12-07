import { describe, expect, it } from "vitest";
import { createReplicaMonitor, HOSXP_REPLICA, InMemoryReplicaStore, PORTAL_REPLICA, replicaTargets } from "./service";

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

  it("keeps the last known binlog position and its time when a check cannot read one", async () => {
    const positioned = { ...ok, Master_Log_File: "mysql-bin.001254", Read_Master_Log_Pos: 10, Relay_Master_Log_File: "mysql-bin.001254", Exec_Master_Log_Pos: 10 };
    const { m } = monitor([positioned, new Error("connect ECONNREFUSED")]);
    const first = (await m.check()).check;
    expect(first.binlog?.readFile).toBe("mysql-bin.001254");
    expect(first.binlogAt).toEqual(NOW);
    const second = (await m.check()).check;
    expect(second).toMatchObject({ state: "unavailable", binlog: first.binlog, binlogAt: NOW });
  });

  it("names the HOSxP replica in its finding", async () => {
    const { m } = monitor([broken, broken], HOSXP_REPLICA);
    await m.check();
    const { finding } = await m.check();
    expect(finding).toMatchObject({ sourceName: "hosxp-db-replica", title: expect.stringContaining("HOSxP") });
  });
});

describe("replicaTargets", () => {
  it("always lists the Portal replica and adds HOSxP only when its connection is set", () => {
    expect(replicaTargets({ portalConnection: "" })).toEqual([{ ...PORTAL_REPLICA, connection: "" }]);
    expect(replicaTargets({ portalConnection: "portal", hosxpConnection: "hosxp" })).toEqual([
      { ...PORTAL_REPLICA, connection: "portal" },
      { ...HOSXP_REPLICA, connection: "hosxp" },
    ]);
  });

  it("leaves out the Portal replica when its check is turned off", () => {
    expect(replicaTargets({ portalConnection: null, hosxpConnection: "hosxp" })).toEqual([{ ...HOSXP_REPLICA, connection: "hosxp" }]);
    expect(replicaTargets({ portalConnection: null })).toEqual([]);
  });
});

describe("replica titles", () => {
  it("names a server added in settings by its own name, without GDCC", async () => {
    const broken = { Slave_IO_Running: "No", Slave_SQL_Running: "Yes", Seconds_Behind_Master: null };
    const store = new InMemoryReplicaStore();
    const m = createReplicaMonitor({ target: { source: "replica-server:abc", subject: "replica .252", where: "replica .252" }, fetchStatus: async () => broken, store });
    await m.check();
    const { finding } = await m.check();
    expect(finding).toMatchObject({ sourceName: "replica-server:abc", title: "replica replica .252 หยุดทำงาน" });
  });
});
