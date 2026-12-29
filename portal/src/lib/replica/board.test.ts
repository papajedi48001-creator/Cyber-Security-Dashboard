import { describe, expect, it } from "vitest";
import { boardSummary, compareMatrix, pairTone, replicaKind } from "./board";

const server = (name: string, state: string, lag: number | null = 0) => ({ name, view: { state: state as never, check: { lagSeconds: lag } } });
const table = (t: string, state: string, difference: number | null = 0) => ({ table: t, state: state as never, difference });
const pair = (id: string, name: string, tables: ReturnType<typeof table>[]) => ({ pair: { id, name }, tables });

describe("boardSummary", () => {
  it("counts healthy replicas, worst lag, matching tables and nothing to look at", () => {
    const s = boardSummary([server("GDCC", "healthy", 0), server("R1", "healthy", 4)], [pair("p", "A", [table("hos.a", "match"), table("hos.b", "match")])]);
    expect(s.replicas).toMatchObject({ value: "2 / 2", tone: "ok", fraction: 1 });
    expect(s.lag).toMatchObject({ value: "4 วิ", tone: "ok" });
    expect(s.tables).toMatchObject({ value: "2 / 2", tone: "ok" });
    expect(s.attention).toMatchObject({ value: "0", tone: "ok" });
  });

  it("never shows a stale replica as healthy and names it under things to look at", () => {
    const s = boardSummary([server("GDCC", "healthy"), server("R2", "stale", null)], []);
    expect(s.replicas).toMatchObject({ value: "1 / 2", tone: "warn" });
    expect(s.lag.note).toContain("ไม่รวม 1 เครื่อง");
    expect(s.attention.value).toBe("1");
    expect(s.attention.note).toContain("R2");
  });

  it("shows unknown lag and an unknown tone when no replica has a fresh check", () => {
    const s = boardSummary([server("R2", "unavailable", null)], []);
    expect(s.lag).toMatchObject({ value: "ไม่ทราบ", tone: "unknown" });
    expect(s.replicas.tone).toBe("bad");
  });

  it("marks a table mismatch as bad and a replica behind as warn", () => {
    const behind = boardSummary([], [pair("p", "GDCC", [table("hos.a", "match"), table("hos.b", "behind", 12)])]);
    expect(behind.tables).toMatchObject({ value: "1 / 2", tone: "warn" });
    expect(behind.attention.note).toContain("hos.b");
    const mismatch = boardSummary([], [pair("p", "GDCC", [table("hos.a", "mismatch", -3)])]);
    expect(mismatch.tables.tone).toBe("bad");
    expect(mismatch.attention.tone).toBe("bad");
  });

  it("shows unknown, not zero, when nothing is configured", () => {
    const s = boardSummary([], []);
    expect(s.replicas).toMatchObject({ value: "-", tone: "unknown" });
    expect(s.tables).toMatchObject({ value: "-", tone: "unknown" });
  });
});

describe("compareMatrix", () => {
  it("lists every table once, in order, with one cell per pair and null where a pair does not compare it", () => {
    const m = compareMatrix([pair("p1", "R1", [table("hos.a", "match"), table("hos.b", "match")]), pair("p2", "GDCC", [table("hos.b", "behind", 12), table("hos.c", "match")])]);
    expect(m.map((r) => r.table)).toEqual(["hos.a", "hos.b", "hos.c"]);
    expect(m[0]!.cells.map((c) => c?.state ?? null)).toEqual(["match", null]);
    expect(m[1]!.cells[1]).toMatchObject({ state: "behind", difference: 12 });
  });
});

describe("pairTone", () => {
  it("is ok only when every table matches", () => {
    expect(pairTone([table("a", "match"), table("b", "match")])).toBe("ok");
    expect(pairTone([table("a", "match"), table("b", "behind", 3)])).toBe("warn");
    expect(pairTone([table("a", "match"), table("b", "error")])).toBe("bad");
    expect(pairTone([table("a", "stale"), table("b", "mismatch", 1)])).toBe("bad");
  });

  it("is unknown, never ok, when a result is stale or there are no tables", () => {
    expect(pairTone([table("a", "match"), table("b", "stale", null)])).toBe("unknown");
    expect(pairTone([table("a", "behind", 3), table("b", "stale", null)])).toBe("unknown");
    expect(pairTone([])).toBe("unknown");
  });
});

describe("replicaKind", () => {
  it("draws a server for a replica on the hospital network", () => {
    expect(replicaKind("HOSxP >> Replica1", "10.0.0.5")).toBe("server");
    expect(replicaKind("HOSxP >> Replica1", "172.20.0.5")).toBe("server");
    expect(replicaKind("HOSxP >> Replica1", "hosxp-replica")).toBe("server");
  });

  it("draws a cloud for GDCC, a tunnel on the Portal host, or a public address", () => {
    expect(replicaKind("HOSxP >> GDCC Replica", "10.0.0.5")).toBe("cloud");
    expect(replicaKind("HOSxP >> DGCC Replica", "10.0.0.5")).toBe("cloud");
    expect(replicaKind("Offsite", "host.docker.internal")).toBe("cloud");
    expect(replicaKind("Offsite", "203.0.113.7")).toBe("cloud");
  });
});
