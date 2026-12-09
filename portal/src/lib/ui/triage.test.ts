import { describe, expect, it } from "vitest";
import {
  backupModuleTriage,
  backupsTriage,
  dbReplicaTriage,
  duoTriage,
  gdccFilesTriage,
  incidentsTriage,
  notificationsTriage,
  replicasTriage,
  sortBoard,
  portsTriage,
  sourcesTriage,
  wafTriage,
} from "./triage";

const noOpen = { P1: 0, P2: 0, P3: 0, P4: 0 };

describe("incidentsTriage", () => {
  it("asks for action when an SLA is due soon or breached", () => {
    expect(incidentsTriage({ open: { ...noOpen, P3: 1 }, attention: 1 }).level).toBe("act");
  });
  it("asks for action while any P1 is open", () => {
    expect(incidentsTriage({ open: { ...noOpen, P1: 1 }, attention: 0 }).level).toBe("act");
  });
  it("asks for a check when incidents are open but within SLA", () => {
    expect(incidentsTriage({ open: { ...noOpen, P4: 2 }, attention: 0 }).level).toBe("check");
  });
  it("is calm with no open incidents", () => {
    expect(incidentsTriage({ open: noOpen, attention: 0 }).level).toBe("ok");
  });
});

describe("sourcesTriage", () => {
  it("is unknown, never calm, when the Wazuh pull is stale", () => {
    expect(sourcesTriage({ connectorFresh: false, statuses: ["healthy"] }).level).toBe("unknown");
  });
  it("is unknown when no sources are registered", () => {
    expect(sourcesTriage({ connectorFresh: true, statuses: [] }).level).toBe("unknown");
  });
  it("asks for action when a source has gone silent", () => {
    expect(sourcesTriage({ connectorFresh: true, statuses: ["healthy", "stale", "unknown"] }).level).toBe("act");
  });
  it("is unknown when a source has never reported", () => {
    expect(sourcesTriage({ connectorFresh: true, statuses: ["healthy", "unknown"] }).level).toBe("unknown");
  });
  it("is calm only when every source is healthy", () => {
    expect(sourcesTriage({ connectorFresh: true, statuses: ["healthy", "healthy"] }).level).toBe("ok");
  });
});

describe("backupsTriage", () => {
  it("is unknown when no jobs are tracked", () => {
    expect(backupsTriage({ healths: [], unverified: 0 }).level).toBe("unknown");
  });
  it("asks for action on a failing, stale or unencrypted job", () => {
    for (const bad of ["failing", "stale", "unencrypted"] as const)
      expect(backupsTriage({ healths: ["ok", bad], unverified: 0 }).level).toBe("act");
  });
  it("is unknown when a job has no data", () => {
    expect(backupsTriage({ healths: ["ok", "unknown"], unverified: 0 }).level).toBe("unknown");
  });
  it("asks for a check when backups run but recovery is unverified", () => {
    expect(backupsTriage({ healths: ["ok"], unverified: 1 }).level).toBe("check");
  });
  it("is calm when every job is on schedule and recovery is verified", () => {
    expect(backupsTriage({ healths: ["ok"], unverified: 0 }).level).toBe("ok");
  });
});

describe("backupModuleTriage", () => {
  const ok = { level: "ok" as const, text: "ปกติ" };
  const unknown = { level: "unknown" as const, text: "ไม่มีข้อมูล" };
  const noJobs = backupsTriage({ healths: [], unverified: 0 });

  it("ignores the job list when no jobs are tracked and other backup data is known", () => {
    const t = backupModuleTriage({ jobsTracked: 0, jobs: noJobs, parts: [{ name: "ไฟล์ HOSxP", triage: ok }, { name: "Replica", triage: ok }] });
    expect(t.level).toBe("ok");
    expect(t.text).toContain("ไฟล์ HOSxP");
  });
  it("takes the worst part and names it", () => {
    const act = { level: "act" as const, text: "replica หยุดทำงาน" };
    const t = backupModuleTriage({ jobsTracked: 0, jobs: noJobs, parts: [{ name: "ไฟล์ HOSxP", triage: ok }, { name: "Replica", triage: act }] });
    expect(t).toEqual({ level: "act", text: "Replica: replica หยุดทำงาน" });
  });
  it("counts tracked jobs like any other part", () => {
    const jobs = backupsTriage({ healths: ["failing"], unverified: 0 });
    expect(backupModuleTriage({ jobsTracked: 1, jobs, parts: [{ name: "ไฟล์ HOSxP", triage: ok }] }).level).toBe("act");
  });
  it("stays unknown, never calm, when nothing reports", () => {
    expect(backupModuleTriage({ jobsTracked: 0, jobs: noJobs, parts: [{ name: "ไฟล์ HOSxP", triage: unknown }] }).level).toBe("unknown");
    expect(backupModuleTriage({ jobsTracked: 0, jobs: noJobs, parts: [] }).level).toBe("unknown");
  });
  it("is unknown when one part is unknown and the rest are calm", () => {
    expect(backupModuleTriage({ jobsTracked: 0, jobs: noJobs, parts: [{ name: "ไฟล์ HOSxP", triage: ok }, { name: "Replica", triage: unknown }] }).level).toBe("unknown");
  });
});

describe("portsTriage", () => {
  it("asks for action on an unapproved exposure even if the scan is old", () => {
    expect(portsTriage({ scanStatus: "stale", openExposures: 1 }).level).toBe("act");
  });
  it("is unknown without a current scan", () => {
    expect(portsTriage({ scanStatus: "missing", openExposures: 0 }).level).toBe("unknown");
    expect(portsTriage({ scanStatus: "stale", openExposures: 0 }).level).toBe("unknown");
  });
  it("is calm with a current scan and nothing unapproved", () => {
    expect(portsTriage({ scanStatus: "fresh", openExposures: 0 }).level).toBe("ok");
  });
});

describe("wafTriage", () => {
  it("is calm only with fresh sampled data", () => {
    expect(wafTriage({ status: "fresh" }).level).toBe("ok");
    for (const status of ["stale", "error", "unavailable"] as const) expect(wafTriage({ status }).level).toBe("unknown");
  });
});

describe("duoTriage", () => {
  it("maps the manual check schedule", () => {
    expect(duoTriage({ state: "current" }).level).toBe("ok");
    expect(duoTriage({ state: "overdue" }).level).toBe("check");
    expect(duoTriage({ state: "never_checked" }).level).toBe("unknown");
  });
});

describe("notificationsTriage", () => {
  it("asks for action when no channel is configured", () => {
    expect(notificationsTriage({ channels: 0, failures: 0 }).level).toBe("act");
  });
  it("asks for action when deliveries are failing", () => {
    expect(notificationsTriage({ channels: 2, failures: 1 }).level).toBe("act");
  });
  it("is calm when channels are configured and delivering", () => {
    expect(notificationsTriage({ channels: 1, failures: 0 }).level).toBe("ok");
  });
});

describe("replicasTriage", () => {
  const hosxp = "ฐานข้อมูล HOSxP";
  it("is unknown when no replica is monitored", () => {
    expect(replicasTriage([]).level).toBe("unknown");
  });
  it("asks for action when a replica is broken or unreachable, naming it", () => {
    const t = replicasTriage([{ subject: hosxp, state: "broken" }]);
    expect(t.level).toBe("act");
    expect(t.text).toContain("HOSxP");
    expect(replicasTriage([{ subject: hosxp, state: "unavailable" }]).level).toBe("act");
  });
  it("tells a stopped replica apart from one the Portal cannot reach", () => {
    expect(replicasTriage([{ subject: hosxp, state: "broken" }]).text).toBe("replication หยุดทำงาน: ฐานข้อมูล HOSxP");
    const unreachable = replicasTriage([{ subject: hosxp, state: "unavailable" }]);
    expect(unreachable.level).toBe("act");
    expect(unreachable.text).toBe("Portal เชื่อมต่อไปตรวจไม่ได้ (ตรวจ tunnel และ VM GDCC): ฐานข้อมูล HOSxP");
  });
  it("shows the binlog line of a single replica in place of its name", () => {
    expect(replicasTriage([{ subject: hosxp, state: "healthy", detail: "binlog 1254 / 1254 · ล่าช้า 0 วินาที" }]).text).toBe(
      "binlog 1254 / 1254 · ล่าช้า 0 วินาที",
    );
    expect(replicasTriage([{ subject: hosxp, state: "lagging", detail: "binlog 1252 / 1254 · ล่าช้า 14 นาที" }]).text).toBe(
      "replica ล่าช้าเกินเกณฑ์: binlog 1252 / 1254 · ล่าช้า 14 นาที",
    );
    expect(replicasTriage([{ subject: hosxp, state: "broken", detail: "binlog 1250 / 1254 · Duplicate entry" }]).text).toBe(
      "replication หยุดที่ binlog 1250 / 1254 · Duplicate entry",
    );
    const unknown = replicasTriage([{ subject: hosxp, state: "stale", detail: "ล่าสุดที่รู้ binlog 1254 / 1254 (10:55)" }]);
    expect(unknown).toEqual({ level: "unknown", text: "ไม่มีผลตรวจล่าสุด: ล่าสุดที่รู้ binlog 1254 / 1254 (10:55)" });
  });
  it("names each replica beside its binlog line when there are several", () => {
    const t = replicasTriage([
      { subject: hosxp, state: "healthy", detail: "binlog 1254 / 1254 · ล่าช้า 0 วินาที" },
      { subject: "ฐานข้อมูล Portal", state: "healthy", detail: "binlog 7 / 7 · ล่าช้า 0 วินาที" },
    ]);
    expect(t.text).toBe("ทำงานปกติ: ฐานข้อมูล HOSxP binlog 1254 / 1254 · ล่าช้า 0 วินาที, ฐานข้อมูล Portal binlog 7 / 7 · ล่าช้า 0 วินาที");
  });
  it("asks for a check when a replica is lagging", () => {
    expect(replicasTriage([{ subject: hosxp, state: "lagging" }]).level).toBe("check");
  });
  it("never shows stale or unconfigured checks as healthy", () => {
    expect(replicasTriage([{ subject: hosxp, state: "stale" }]).level).toBe("unknown");
    expect(replicasTriage([{ subject: hosxp, state: "not_configured" }]).level).toBe("unknown");
    expect(replicasTriage([{ subject: hosxp, state: "healthy" }, { subject: "ฐานข้อมูล Portal", state: "stale" }]).level).toBe("unknown");
  });
  it("is ok only when every monitored replica is healthy", () => {
    const t = replicasTriage([{ subject: hosxp, state: "healthy" }]);
    expect(t.level).toBe("ok");
    expect(t.text).toContain("HOSxP");
  });
});

describe("gdccFilesTriage", () => {
  const file = (backupDate: string, checksum: "verified" | "missing" = "verified") => ({ backupDate, checksum, small: false });
  const fresh = {
    configured: true,
    state: "fresh" as const,
    files: [file("2026-11-27"), file("2026-11-26")],
    days: [
      { date: "2026-11-27", state: "present" as const },
      { date: "2026-11-26", state: "present" as const },
    ],
    volume: { usedPercent: 42.5, level: "ok" as const },
  };
  it("is unknown when the GDCC status is not set up, missing or old", () => {
    expect(gdccFilesTriage({ ...fresh, configured: false }).level).toBe("unknown");
    expect(gdccFilesTriage({ ...fresh, state: "unavailable", files: [], days: [], volume: null }).level).toBe("unknown");
    const stale = gdccFilesTriage({ ...fresh, state: "stale" });
    expect(stale.level).toBe("unknown");
    expect(stale.text).toContain("30 นาที");
  });
  it("asks for action when there is no file or a past day is missing", () => {
    expect(gdccFilesTriage({ ...fresh, files: [], days: [] }).level).toBe("act");
    const missing = gdccFilesTriage({ ...fresh, days: [...fresh.days, { date: "2026-11-25", state: "missing" }] });
    expect(missing.level).toBe("act");
    expect(missing.text).toContain("2026-11-25");
  });
  it("asks for a check when the latest checksum is missing, a file is small or the disk is filling", () => {
    expect(gdccFilesTriage({ ...fresh, files: [file("2026-11-27", "missing"), file("2026-11-26")] }).level).toBe("check");
    expect(gdccFilesTriage({ ...fresh, files: [{ ...file("2026-11-27"), small: true }] }).level).toBe("check");
    expect(gdccFilesTriage({ ...fresh, volume: { usedPercent: 80, level: "expand" } }).level).toBe("check");
  });
  it("is ok with today's file still pending, naming the latest date and disk use", () => {
    const t = gdccFilesTriage({ ...fresh, days: [{ date: "2026-11-28", state: "pending" }, ...fresh.days] });
    expect(t.level).toBe("ok");
    expect(t.text).toContain("2026-11-27");
    expect(t.text).toContain("42.5%");
  });
});

describe("sortBoard", () => {
  const t = (name: string, level: "act" | "check" | "unknown" | "ok", group?: string) => ({ name, triage: { level, text: "" }, group });
  it("puts the worst first and keeps a group's tiles side by side at its worst level", () => {
    const sorted = sortBoard([t("unknown", "unknown"), t("files", "check", "gdcc"), t("act", "act"), t("replica", "ok", "gdcc"), t("check", "check")]);
    expect(sorted.map((x) => x.name)).toEqual(["act", "files", "replica", "check", "unknown"]);
  });
});

describe("dbReplicaTriage", () => {
  it("is unknown without reports and when a pair is stale, never ok", () => {
    expect(dbReplicaTriage([]).level).toBe("unknown");
    expect(dbReplicaTriage([{ pair: "a", state: "healthy" }, { pair: "b", state: "stale" }]).level).toBe("unknown");
  });
  it("puts a broken pair first, then lag", () => {
    expect(dbReplicaTriage([{ pair: "a", state: "lagging" }, { pair: "b", state: "broken" }])).toEqual({ level: "act", text: "replica หยุดทำงาน: b" });
    expect(dbReplicaTriage([{ pair: "a", state: "lagging" }]).level).toBe("check");
    expect(dbReplicaTriage([{ pair: "a", state: "healthy" }])).toEqual({ level: "ok", text: "ทำสำเนาปกติ 1 คู่" });
  });
  it("counts servers the Portal checks itself, and never calls a stale one ok", () => {
    expect(dbReplicaTriage([], [{ name: "r252", state: "healthy" }])).toEqual({ level: "ok", text: "ทำสำเนาปกติ 1 เครื่อง" });
    expect(dbReplicaTriage([{ pair: "a", state: "healthy" }], [{ name: "r252", state: "healthy" }])).toEqual({ level: "ok", text: "ทำสำเนาปกติ 1 คู่ 1 เครื่อง" });
    expect(dbReplicaTriage([], [{ name: "r252", state: "unavailable" }])).toEqual({ level: "act", text: "Portal เชื่อมต่อไปตรวจไม่ได้: r252" });
    expect(dbReplicaTriage([{ pair: "a", state: "healthy" }], [{ name: "r252", state: "broken" }]).level).toBe("act");
    expect(dbReplicaTriage([], [{ name: "r252", state: "stale" }])).toEqual({ level: "unknown", text: "ไม่มีผลตรวจล่าสุด: r252" });
    expect(dbReplicaTriage([], [{ name: "r252", state: "lagging" }]).level).toBe("check");
  });
  it("asks for a check when compared tables do not match, and is unknown when they cannot be read", () => {
    const ok = [{ name: "r252", state: "healthy" as const }];
    expect(dbReplicaTriage([], ok, [{ table: "demo.visits", state: "mismatch" }])).toEqual({ level: "check", text: "ตารางไม่ตรงกัน: demo.visits" });
    expect(dbReplicaTriage([], ok, [{ table: "demo.visits", state: "error" }])).toEqual({ level: "unknown", text: "เทียบตารางไม่ได้: demo.visits" });
    expect(dbReplicaTriage([], ok, [{ table: "demo.visits", state: "behind" }, { table: "demo.orders", state: "match" }]).level).toBe("ok");
    expect(dbReplicaTriage([], [{ name: "r252", state: "broken" }], [{ table: "demo.visits", state: "mismatch" }]).level).toBe("act");
  });
});
