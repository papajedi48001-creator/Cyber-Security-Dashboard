import { describe, expect, it } from "vitest";
import { figure, issues, overviewStats, ratio, triageTone, unknownStat } from "./stat";

describe("triageTone", () => {
  it("maps each triage level to a stat card tone", () => {
    expect(triageTone("act")).toBe("bad");
    expect(triageTone("check")).toBe("warn");
    expect(triageTone("unknown")).toBe("unknown");
    expect(triageTone("ok")).toBe("ok");
  });
});

describe("ratio", () => {
  it("is ok and full when every item is fine", () => {
    expect(ratio({ ok: 3, total: 3, note: "ทุกงาน" })).toEqual({ value: "3 / 3", note: "ทุกงาน", tone: "ok", fraction: 1 });
  });
  it("warns by default when some items are not fine, and can be marked bad", () => {
    expect(ratio({ ok: 1, total: 4, note: "n" })).toMatchObject({ value: "1 / 4", tone: "warn", fraction: 0.25 });
    expect(ratio({ ok: 1, total: 4, note: "n", short: "bad" }).tone).toBe("bad");
  });
  it("is unknown, never ok or zero, when there is nothing to count or the data is not current", () => {
    expect(ratio({ ok: 0, total: 0, note: "ยังไม่มีงาน" })).toEqual({ value: "-", note: "ยังไม่มีงาน", tone: "unknown", fraction: 0 });
    expect(ratio({ ok: 2, total: 2, note: "ข้อมูลเก่า", unknown: true })).toMatchObject({ value: "ไม่ทราบ", tone: "unknown", fraction: 0 });
  });
});

describe("issues", () => {
  it("is ok at zero and draws a small arc in the given tone otherwise", () => {
    expect(issues({ count: 0, note: "ไม่มี", tone: "bad" })).toEqual({ value: "0", note: "ไม่มี", tone: "ok", fraction: 1 });
    expect(issues({ count: 2, note: "ต้องดู", tone: "bad" })).toEqual({ value: "2", note: "ต้องดู", tone: "bad", fraction: 0.15 });
  });
  it("is unknown when the count cannot be trusted", () => {
    expect(issues({ count: 0, note: "ดึงข้อมูลไม่ได้", tone: "bad", unknown: true })).toMatchObject({ value: "ไม่ทราบ", tone: "unknown" });
  });
});

describe("figure and unknownStat", () => {
  it("shows a plain figure, or unknown when the data is missing", () => {
    expect(figure({ value: "12", note: "ทั้งหมด" })).toEqual({ value: "12", note: "ทั้งหมด", tone: "ok", fraction: 1 });
    expect(figure({ value: "12", note: "n", unknown: true }).tone).toBe("unknown");
    expect(unknownStat("ยังไม่เคยตรวจ")).toEqual({ value: "ไม่ทราบ", note: "ยังไม่เคยตรวจ", tone: "unknown", fraction: 0 });
  });
});

describe("overviewStats", () => {
  it("counts the overview tiles by triage level", () => {
    const stats = overviewStats(["act", "check", "ok", "ok", "unknown"]);
    expect(stats.map((s) => [s.label, s.stat.value, s.stat.tone])).toEqual([
      ["ด้านที่ปกติ", "2 / 5", "warn"],
      ["ต้องดำเนินการ", "1", "bad"],
      ["ควรตรวจ", "1", "warn"],
      ["ไม่ทราบสถานะ", "1", "unknown"],
    ]);
  });
  it("shows unknown tiles as hatched, not as fine, and zero of them as fine", () => {
    expect(overviewStats(["unknown"])[3]!.stat).toMatchObject({ tone: "unknown", fraction: 0 });
    expect(overviewStats(["ok"])[3]!.stat).toMatchObject({ value: "0", tone: "ok" });
  });
});
