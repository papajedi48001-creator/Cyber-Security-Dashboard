import { describe, expect, it } from "vitest";
import { evaluatePair, evaluatePairs, parseReplicaReport, sanitizeReportText, tokenMatches, type ReplicaReport, type StoredReport } from "./report";

const NOW = new Date("2026-12-04T03:00:00Z");
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

const replicaBody = {
  format: "db-replica-report/v1",
  pair: "hos-local",
  side: "replica",
  host: "replica-vm",
  generated_at: "2026-12-04T02:59:50Z",
  replication: {
    connection: "hosxp",
    io_running: true,
    sql_running: true,
    seconds_behind_master: 3,
    gtid_io_pos: "0-1-100",
    gtid_slave_pos: "0-1-99",
    last_errno: 0,
    last_error: "",
    master_log_file: "mysql-bin.000010",
    read_master_log_pos: 500,
    relay_master_log_file: "mysql-bin.000010",
    exec_master_log_pos: 400,
  },
  replicated_databases: ["hos"],
  databases: [
    { name: "hos", bytes: 990, tables: 10 },
    { name: "mysql", bytes: 5, tables: 30 },
  ],
  disk: { used_bytes: 100, total_bytes: 1000 },
};

const masterBody = {
  format: "db-replica-report/v1",
  pair: "hos-local",
  side: "master",
  host: "hosxp-master",
  generated_at: "2026-12-04T02:59:50Z",
  binlog: { file: "mysql-bin.000010", position: 500, gtid_binlog_pos: "0-1-100", files: 3, total_bytes: 3000 },
  databases: [
    { name: "hos", bytes: 1000, tables: 10 },
    { name: "hos_log", bytes: 50, tables: 2 },
  ],
};

function stored(body: unknown, secondsAgo = 10): StoredReport {
  const parsed = parseReplicaReport(body);
  if (!parsed.ok) throw new Error(parsed.error);
  return { report: parsed.report, receivedAt: ago(secondsAgo) };
}

describe("parseReplicaReport", () => {
  it("accepts a replica and a master report", () => {
    expect(parseReplicaReport(replicaBody).ok).toBe(true);
    expect(parseReplicaReport(masterBody).ok).toBe(true);
  });

  it("rejects another format, a bad pair name and row-like database names", () => {
    expect(parseReplicaReport({ ...replicaBody, format: "x" }).ok).toBe(false);
    expect(parseReplicaReport({ ...replicaBody, pair: "Bad Pair" }).ok).toBe(false);
    expect(parseReplicaReport({ ...replicaBody, databases: [{ name: "a b'", bytes: 1, tables: 1 }] }).ok).toBe(false);
  });

  it("masks quoted values and long numbers in the replication error", () => {
    const parsed = parseReplicaReport({
      ...replicaBody,
      replication: { ...replicaBody.replication, last_errno: 1062, last_error: "Duplicate entry '0012345' for key 'PRIMARY' on 1234567" },
    });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.report.replication?.last_error).toBe("Duplicate entry '…' for key '…' on #");
  });
});

describe("sanitizeReportText", () => {
  it("removes control characters", () => {
    expect(sanitizeReportText("a\nb")).toBe("a b");
  });
});

describe("tokenMatches", () => {
  it("accepts only the configured bearer token", () => {
    expect(tokenMatches("Bearer s3cret-token", "s3cret-token")).toBe(true);
    expect(tokenMatches("Bearer wrong", "s3cret-token")).toBe(false);
    expect(tokenMatches("s3cret-token", "s3cret-token")).toBe(false);
    expect(tokenMatches(null, "s3cret-token")).toBe(false);
    expect(tokenMatches("Bearer s3cret-token", undefined)).toBe(false);
  });
});

describe("evaluatePair", () => {
  it("waits for the replica side and never shows healthy without it", () => {
    const view = evaluatePair("hos-local", stored(masterBody), null, NOW);
    expect(view.state).toBe("waiting");
    expect(view.volumePercent).toBeNull();
  });

  it("compares replicated databases only and hides system databases", () => {
    const view = evaluatePair("hos-local", stored(masterBody), stored(replicaBody), NOW);
    expect(view.state).toBe("healthy");
    expect(view.volumePercent).toBe(99);
    expect(view.hiddenSystemDatabases).toBe(1);
    expect(view.databases).toEqual([
      expect.objectContaining({ name: "hos", state: "matching" }),
      expect.objectContaining({ name: "hos_log", state: "not_replicated" }),
    ]);
  });

  it("marks a stale replica report as stale", () => {
    expect(evaluatePair("hos-local", stored(masterBody), stored(replicaBody, 600), NOW).state).toBe("stale");
  });

  it("leaves the percentage unknown when the master report is stale or missing", () => {
    const stale = evaluatePair("hos-local", stored(masterBody, 600), stored(replicaBody), NOW);
    expect(stale.volumePercent).toBeNull();
    expect(stale.databases[0]?.state).toBe("master_unknown");
    expect(evaluatePair("hos-local", null, stored(replicaBody), NOW).volumePercent).toBeNull();
  });

  it("reports a stopped thread as broken and high lag as lagging", () => {
    const stopped = { ...replicaBody, replication: { ...replicaBody.replication, sql_running: false, last_errno: 1062 } };
    expect(evaluatePair("p", null, stored(stopped), NOW)).toMatchObject({ state: "broken", reason: "SQL thread หยุดทำงาน (error 1062)" });
    const slow = { ...replicaBody, replication: { ...replicaBody.replication, seconds_behind_master: 900 } };
    expect(evaluatePair("p", null, stored(slow), NOW).state).toBe("lagging");
    const unknownLag = { ...replicaBody, replication: { ...replicaBody.replication, seconds_behind_master: null } };
    expect(evaluatePair("p", null, stored(unknownLag), NOW).state).toBe("lagging");
  });

  it("flags missing databases, missing tables and size differences", () => {
    const replica = {
      ...replicaBody,
      replicated_databases: null,
      databases: [{ name: "hos", bytes: 900, tables: 9 }],
    };
    const view = evaluatePair("p", stored(masterBody), stored(replica), NOW);
    expect(view.databases.map((d) => [d.name, d.state])).toEqual([
      ["hos", "tables_missing"],
      ["hos_log", "missing_on_replica"],
    ]);
    const sized = { ...replica, databases: [{ name: "hos", bytes: 900, tables: 10 }, { name: "hos_log", bytes: 50, tables: 2 }] };
    expect(evaluatePair("p", stored(masterBody), stored(sized), NOW).databases[0]?.state).toBe("size_differs");
  });
});

describe("evaluatePairs", () => {
  it("groups reports by pair", () => {
    const other: ReplicaReport = { ...stored(replicaBody).report, pair: "portal" };
    const views = evaluatePairs([stored(masterBody), stored(replicaBody), { report: other, receivedAt: ago(5) }], NOW);
    expect(views.map((v) => [v.pair, v.master !== null, v.replica !== null])).toEqual([
      ["hos-local", true, true],
      ["portal", false, true],
    ]);
  });
});
