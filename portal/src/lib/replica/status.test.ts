import { describe, expect, it } from "vitest";
import { binlogNumber, evaluateReplicaStatus, replicaDetail, replicaView, sanitizeReplicaError, selectReplicaRow, type ReplicaCheck } from "./status";

const running = { Slave_IO_Running: "Yes", Slave_SQL_Running: "Yes", Seconds_Behind_Master: 10n, Last_IO_Error: "", Last_SQL_Error: "" };

describe("evaluateReplicaStatus", () => {
  it("is healthy when both threads run and lag is within 300 seconds", () => {
    expect(evaluateReplicaStatus(running)).toEqual({ state: "healthy", lagSeconds: 10, ioRunning: true, sqlRunning: true, error: null, binlog: null });
    expect(evaluateReplicaStatus({ ...running, Seconds_Behind_Master: 300 }).state).toBe("healthy");
  });

  it("is lagging above 300 seconds or when lag is unknown", () => {
    expect(evaluateReplicaStatus({ ...running, Seconds_Behind_Master: 301 }).state).toBe("lagging");
    expect(evaluateReplicaStatus({ ...running, Seconds_Behind_Master: null })).toMatchObject({ state: "lagging", lagSeconds: null });
  });

  it("is broken when a thread is stopped or connecting, with the replication error", () => {
    expect(evaluateReplicaStatus({ ...running, Slave_IO_Running: "Connecting", Last_IO_Error: "error connecting to master" })).toMatchObject({
      state: "broken",
      ioRunning: false,
      error: "error connecting to master",
    });
    expect(evaluateReplicaStatus({ ...running, Slave_SQL_Running: "No", Last_SQL_Error: "Duplicate entry" })).toMatchObject({
      state: "broken",
      error: "Duplicate entry",
    });
  });

  it("reads the Replica_* column names too", () => {
    expect(evaluateReplicaStatus({ Replica_IO_Running: "Yes", Replica_SQL_Running: "Yes", Seconds_Behind_Master: 0 }).state).toBe("healthy");
  });

  it("is unavailable when the server is not a replica", () => {
    expect(evaluateReplicaStatus(null)).toMatchObject({ state: "unavailable", error: "เซิร์ฟเวอร์นี้ไม่ได้ตั้งค่าเป็น replica" });
  });
});

describe("sanitizeReplicaError", () => {
  it("removes connection URLs and credentials and shortens the text", () => {
    const text = sanitizeReplicaError(new Error("failed mysql://portal-monitor:hunter2@198.51.100.40:3306/ " + "x".repeat(500)));
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("mysql://");
    expect(text.length).toBeLessThanOrEqual(200);
  });
});

describe("replicaView", () => {
  const now = new Date("2026-11-26T10:00:00Z");
  const check: ReplicaCheck = { state: "healthy", lagSeconds: 1, ioRunning: true, sqlRunning: true, error: null, binlog: null, binlogAt: null, consecutiveFailures: 0, checkedAt: now };

  it("says not configured instead of healthy when monitoring is off", () => {
    expect(replicaView(null, false, now).state).toBe("not_configured");
  });

  it("is stale when the worker has not checked for more than 15 minutes", () => {
    expect(replicaView(check, true, new Date(now.getTime() + 15 * 60_000)).state).toBe("healthy");
    expect(replicaView(check, true, new Date(now.getTime() + 15 * 60_000 + 1)).state).toBe("stale");
    expect(replicaView(null, true, now).state).toBe("stale");
  });
});

describe("selectReplicaRow", () => {
  const portal = { Connection_name: "portal", Slave_IO_Running: "Yes" };
  const hosxp = { Connection_name: "hosxp", Slave_IO_Running: "No" };
  const unnamed = { Connection_name: "", Slave_IO_Running: "Yes" };

  it("picks the named multi-source connection from SHOW ALL REPLICAS STATUS", () => {
    expect(selectReplicaRow([portal, hosxp], "hosxp")).toBe(hosxp);
    expect(selectReplicaRow([portal, hosxp], "portal")).toBe(portal);
  });

  it("picks the unnamed default connection with an empty name", () => {
    expect(selectReplicaRow([unnamed], "")).toBe(unnamed);
  });

  it("returns null when the connection does not exist, so it is never shown as healthy", () => {
    expect(selectReplicaRow([portal], "hosxp")).toBeNull();
    expect(selectReplicaRow([], "")).toBeNull();
    expect(evaluateReplicaStatus(selectReplicaRow([portal], "hosxp")).state).toBe("unavailable");
  });
});

describe("binlog position", () => {
  const positioned = {
    ...running,
    Master_Log_File: "mysql-bin.001254",
    Read_Master_Log_Pos: 4_512_330n,
    Relay_Master_Log_File: "mysql-bin.001252",
    Exec_Master_Log_Pos: 98_100n,
  };

  it("keeps the file the replica has read up to and the file it has applied up to", () => {
    expect(evaluateReplicaStatus(positioned).binlog).toEqual({
      readFile: "mysql-bin.001254",
      readPos: 4_512_330,
      execFile: "mysql-bin.001252",
      execPos: 98_100,
    });
  });

  it("has no binlog position when the status row has none", () => {
    expect(evaluateReplicaStatus(running).binlog).toBeNull();
    expect(evaluateReplicaStatus(null).binlog).toBeNull();
  });

  it("reads the number from a binlog file name", () => {
    expect(binlogNumber("mysql-bin.001254")).toBe(1254);
    expect(binlogNumber("hos-bin.000007")).toBe(7);
    expect(binlogNumber("no-number")).toBeNull();
  });
});

describe("replicaDetail", () => {
  const binlog = { readFile: "mysql-bin.001254", readPos: 500, execFile: "mysql-bin.001252", execPos: 100 };
  const base: ReplicaCheck = {
    state: "lagging",
    lagSeconds: 840,
    ioRunning: true,
    sqlRunning: true,
    error: null,
    binlog,
    binlogAt: new Date("2026-12-02T03:55:00Z"),
    consecutiveFailures: 1,
    checkedAt: new Date("2026-12-02T03:55:00Z"),
  };

  it("shows applied / read binlog numbers and the lag", () => {
    expect(replicaDetail({ ...base, state: "healthy", lagSeconds: 0, binlog: { ...binlog, execFile: binlog.readFile } }, "healthy")).toBe(
      "binlog 1254 / 1254 · ล่าช้า 0 วินาที",
    );
    expect(replicaDetail(base, "lagging")).toBe("binlog 1252 / 1254 · ล่าช้า 14 นาที");
  });

  it("names where a stopped replica stopped and why", () => {
    expect(replicaDetail({ ...base, state: "broken", lagSeconds: null, error: "Duplicate entry" }, "broken")).toBe(
      "binlog 1252 / 1254 · Duplicate entry",
    );
  });

  it("shows the last known position with its time when the replica cannot be checked", () => {
    const unreachable = { ...base, state: "unavailable" as const, lagSeconds: null, checkedAt: new Date("2026-12-02T04:20:00Z") };
    expect(replicaDetail(unreachable, "unavailable")).toBe("ล่าสุดที่รู้ binlog 1252 / 1254 (10:55)");
    expect(replicaDetail(unreachable, "stale")).toBe("ล่าสุดที่รู้ binlog 1252 / 1254 (10:55)");
  });

  it("is empty without any binlog position", () => {
    expect(replicaDetail({ ...base, binlog: null, binlogAt: null }, "unavailable")).toBe("");
    expect(replicaDetail(null, "stale")).toBe("");
  });
});
