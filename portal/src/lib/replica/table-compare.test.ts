import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createAuditLog, InMemoryAuditStore } from "../audit";
import { ForbiddenError } from "../auth/authorize";
import { createSecretBox } from "../settings/secrets";
import {
  countSql,
  createTableCompareSettings,
  describeCompareError,
  evaluateTable,
  InMemoryTableCompareStore,
  isDue,
  parseTables,
  runComparison,
  TableCompareError,
} from "./table-compare";

const admin = { id: "u-admin", username: "admin", role: "SECURITY_ADMINISTRATOR" as const };
const operator = { id: "u-op", username: "op", role: "SECURITY_OPERATOR" as const };
const NOW = new Date("2026-12-07T06:00:00Z");

// Synthetic names and documentation addresses (RFC 5737) only.
const INPUT = {
  name: "HOSxP master/replica",
  masterHost: "198.51.100.54",
  masterPort: "3306",
  masterUser: "portal-compare",
  masterSecret: "synthetic-master-pw",
  replicaHost: "198.51.100.52",
  replicaPort: "3306",
  replicaUser: "portal-compare",
  replicaSecret: "synthetic-replica-pw",
  tables: "demo.visits\ndemo.orders",
  intervalMinutes: "30",
};

function setup(opts: { key?: boolean } = {}) {
  const store = new InMemoryTableCompareStore();
  const auditStore = new InMemoryAuditStore();
  let n = 0;
  const service = createTableCompareSettings({
    store,
    audit: createAuditLog(auditStore),
    box: opts.key === false ? null : createSecretBox(randomBytes(32)),
    clock: () => NOW,
    newId: () => `cmp${++n}`,
  });
  return { store, auditStore, service };
}

describe("parseTables", () => {
  it("reads one db.table per line or comma, trims and de-duplicates", () => {
    expect(parseTables(" demo.visits \n demo.orders, demo.visits\n\n")).toEqual([
      { database: "demo", table: "visits" },
      { database: "demo", table: "orders" },
    ]);
  });
  it("refuses anything that is not a plain db.table name", () => {
    for (const bad of ["visits", "demo.visits;drop", "demo.`x`", "demo.a b", "a.b.c", ""]) expect(() => parseTables(bad)).toThrow(TableCompareError);
    expect(() => parseTables(Array.from({ length: 51 }, (_, i) => `demo.t${i}`).join("\n"))).toThrow(TableCompareError);
  });
});

describe("countSql", () => {
  it("counts rows, and reads MAX only of the given auto-increment key", () => {
    expect(countSql({ database: "demo", table: "visits" }, null)).toBe("SELECT COUNT(*) AS n FROM `demo`.`visits`");
    expect(countSql({ database: "demo", table: "visits" }, "id")).toBe("SELECT COUNT(*) AS n, MAX(`id`) AS k FROM `demo`.`visits`");
    expect(() => countSql({ database: "demo", table: "visits" }, "id`; x")).toThrow(TableCompareError);
  });
});

describe("evaluateTable", () => {
  const side = (rows: number, maxKey: number | null = null) => ({ rows, maxKey, error: null });
  const at = NOW;
  it("matches when rows and last key agree", () => {
    expect(evaluateTable({ master: side(10, 99), replica: side(10, 99), checkedAt: at }, 30, NOW)).toMatchObject({ state: "match", difference: 0 });
  });
  it("calls a replica with fewer rows and an older last key behind, not broken", () => {
    expect(evaluateTable({ master: side(12, 101), replica: side(10, 99), checkedAt: at }, 30, NOW)).toMatchObject({ state: "behind", difference: -2 });
  });
  it("flags extra rows on the replica, or a newer key there, as a mismatch", () => {
    expect(evaluateTable({ master: side(10, 99), replica: side(11, 100), checkedAt: at }, 30, NOW).state).toBe("mismatch");
    expect(evaluateTable({ master: side(10, 99), replica: side(9, 120), checkedAt: at }, 30, NOW).state).toBe("mismatch");
  });
  it("shows an error side as error and an old result as stale, never as a match", () => {
    expect(evaluateTable({ master: side(1), replica: { rows: null, maxKey: null, error: "timeout" }, checkedAt: at }, 30, NOW).state).toBe("error");
    expect(evaluateTable({ master: side(10), replica: side(10), checkedAt: new Date(NOW.getTime() - 70 * 60_000) }, 30, NOW).state).toBe("stale");
    expect(evaluateTable(null, 30, NOW).state).toBe("stale");
  });
});

describe("isDue", () => {
  it("runs a pair when it never ran or its interval has passed", () => {
    expect(isDue(null, 30, NOW)).toBe(true);
    expect(isDue(new Date(NOW.getTime() - 29 * 60_000), 30, NOW)).toBe(false);
    expect(isDue(new Date(NOW.getTime() - 30 * 60_000), 30, NOW)).toBe(true);
  });
});

describe("table compare settings", () => {
  it("adds a pair, lists it without passwords, and audits without them", async () => {
    const { service, auditStore } = setup();
    const id = await service.add(admin, INPUT, "c");
    const [view] = await service.list(admin);
    expect(view).toMatchObject({ id, name: "HOSxP master/replica", masterHost: "198.51.100.54", replicaHost: "198.51.100.52", intervalMinutes: 30, enabled: true });
    expect(view!.tables).toEqual([{ database: "demo", table: "visits" }, { database: "demo", table: "orders" }]);
    const text = JSON.stringify([await service.list(admin), auditStore.records]);
    expect(text).not.toContain("synthetic-master-pw");
    expect(text).not.toContain("synthetic-replica-pw");
    expect(auditStore.records.at(-1)).toMatchObject({ action: "table_compare.added", targetId: id });
  });

  it("gives the worker due pairs with both URLs, and records the run", async () => {
    const { service } = setup();
    const id = await service.add(admin, { ...INPUT, masterSecret: "p@ss:w/rd" }, "c");
    const [job] = await service.duePairs(NOW);
    expect(job).toMatchObject({ id, tables: [{ database: "demo", table: "visits" }, { database: "demo", table: "orders" }] });
    expect(decodeURIComponent(new URL(job!.masterUrl).password)).toBe("p@ss:w/rd");
    expect(new URL(job!.replicaUrl).hostname).toBe("198.51.100.52");
    await service.markRun(id, NOW);
    expect(await service.duePairs(new Date(NOW.getTime() + 10 * 60_000))).toEqual([]);
    expect(await service.duePairs(new Date(NOW.getTime() + 30 * 60_000))).toHaveLength(1);
  });

  it("keeps stored passwords on a blank edit and stops a disabled pair", async () => {
    const { service } = setup();
    const id = await service.add(admin, INPUT, "c");
    await service.update(admin, id, { ...INPUT, tables: "demo.visits", masterSecret: "", replicaSecret: "" }, "c");
    const [job] = await service.duePairs(NOW);
    expect(job!.tables).toEqual([{ database: "demo", table: "visits" }]);
    expect(decodeURIComponent(new URL(job!.replicaUrl).password)).toBe("synthetic-replica-pw");
    await service.setEnabled(admin, id, false, "c");
    expect(await service.duePairs(NOW)).toEqual([]);
  });

  it("validates the interval, hosts and passwords, and needs the key", async () => {
    const { service } = setup();
    await expect(service.add(admin, { ...INPUT, intervalMinutes: "5" }, "c")).rejects.toThrow(TableCompareError);
    await expect(service.add(admin, { ...INPUT, masterHost: "bad host" }, "c")).rejects.toThrow(TableCompareError);
    await expect(service.add(admin, { ...INPUT, replicaSecret: "" }, "c")).rejects.toThrow(TableCompareError);
    const none = setup({ key: false }).service;
    await expect(none.add(admin, INPUT, "c")).rejects.toThrow(TableCompareError);
    expect(await none.duePairs(NOW)).toEqual([]);
  });

  it("lists pairs in the order an administrator set, for settings and for the display page", async () => {
    const { service, auditStore } = setup();
    const ids: string[] = [];
    for (const name of ["A", "B", "C"]) ids.push(await service.add(admin, { ...INPUT, name }, "c1"));
    const [a, b, c] = ids as [string, string, string];
    await service.reorder(admin, [c, a, b], "c2");
    expect((await service.list(admin)).map((p) => p.name)).toEqual(["C", "A", "B"]);
    expect((await service.listForDisplay()).map((p) => p.name)).toEqual(["C", "A", "B"]);
    expect(auditStore.records.at(-1)).toMatchObject({ action: "table_compare.reordered" });

    // An edit or a worker run must not move a pair, and a new pair goes last.
    await service.update(admin, c, { ...INPUT, name: "C2", masterSecret: "", replicaSecret: "" }, "c3");
    await service.markRun(a, NOW);
    await service.add(admin, { ...INPUT, name: "D" }, "c4");
    expect((await service.list(admin)).map((p) => p.name)).toEqual(["C2", "A", "B", "D"]);
  });

  it("ignores unknown and repeated ids when reordering, keeps unnamed pairs, and skips the audit when nothing moved", async () => {
    const { service, auditStore } = setup();
    const a = await service.add(admin, { ...INPUT, name: "A" }, "c1");
    const b = await service.add(admin, { ...INPUT, name: "B" }, "c1");
    const before = auditStore.records.length;
    await service.reorder(admin, [a, b], "c2");
    expect(auditStore.records.length).toBe(before);
    await service.reorder(admin, [b, "nope", b], "c3");
    expect((await service.list(admin)).map((p) => p.name)).toEqual(["B", "A"]);
    await expect(service.reorder(operator, [a, b], "c4")).rejects.toThrow(ForbiddenError);
  });

  it("is for administrators only", async () => {
    const { service } = setup();
    await expect(service.list(operator)).rejects.toThrow(ForbiddenError);
    await expect(service.add(operator, INPUT, "c")).rejects.toThrow(ForbiddenError);
  });
});

describe("runComparison", () => {
  const job = {
    id: "cmp1",
    name: "pair",
    masterUrl: "mysql://m",
    replicaUrl: "mysql://r",
    tables: [
      { database: "demo", table: "visits" },
      { database: "demo", table: "orders" },
    ],
  };

  it("counts each table on both sides with the master's auto-increment key, then closes both", async () => {
    const closed: string[] = [];
    const counts: Record<string, Record<string, { rows: number; maxKey: number | null }>> = {
      "mysql://m": { "demo.visits": { rows: 10, maxKey: 99 }, "demo.orders": { rows: 5, maxKey: null } },
      "mysql://r": { "demo.visits": { rows: 9, maxKey: 98 }, "demo.orders": { rows: 5, maxKey: null } },
    };
    const keysAsked: string[] = [];
    const results = await runComparison(
      job,
      async (url) => ({
        autoIncrementKey: async (t) => {
          keysAsked.push(`${url}:${t.table}`);
          return t.table === "visits" ? "id" : null;
        },
        count: async (t, key) => {
          if (t.table === "visits") expect(key).toBe("id");
          return counts[url]![`${t.database}.${t.table}`]!;
        },
        close: async () => void closed.push(url),
      }),
      () => NOW,
    );
    expect(keysAsked).toEqual(["mysql://m:visits", "mysql://m:orders"]);
    expect(results).toEqual([
      { table: job.tables[0], result: { master: { rows: 10, maxKey: 99, error: null }, replica: { rows: 9, maxKey: 98, error: null }, checkedAt: NOW } },
      { table: job.tables[1], result: { master: { rows: 5, maxKey: null, error: null }, replica: { rows: 5, maxKey: null, error: null }, checkedAt: NOW } },
    ]);
    expect(closed.sort()).toEqual(["mysql://m", "mysql://r"]);
  });

  it("records a side that cannot connect or count as an error without credentials", async () => {
    const results = await runComparison(
      job,
      async (url) => {
        if (url === "mysql://r") throw new Error("connect failed mysql://portal-compare:hunter2@198.51.100.52/");
        return { autoIncrementKey: async () => null, count: async () => ({ rows: 1, maxKey: null }), close: async () => undefined };
      },
      () => NOW,
    );
    expect(results[0]!.result.master.rows).toBe(1);
    expect(results[0]!.result.replica.error).toBeTruthy();
    expect(JSON.stringify(results)).not.toContain("hunter2");
  });
});

describe("describeCompareError", () => {
  const side = (error: string | null) => ({ rows: error ? null : 1, maxKey: null, error });
  const result = (master: string | null, replica: string | null) => ({ master: side(master), replica: side(replica), checkedAt: new Date(0) });

  it("names the side and explains a missing table grant", () => {
    const text = describeCompareError(result(null, "Invalid `prisma.$queryRawUnsafe()` invocation: Raw query failed. Code: `1142`. Message: `SELECT command denied`"));
    expect(text).toMatch(/^Replica: /);
    expect(text).toContain("ไม่มีสิทธิ์ SELECT");
  });

  it("explains a rejected login and points at account, password and port", () => {
    const text = describeCompareError(result(null, "Authentication failed against database server, the provided database credentials for `portal-compare` are not valid."));
    expect(text).toContain("Replica: ");
    expect(text).toContain("รหัสผ่าน");
    expect(text).toContain("พอร์ต");
  });

  it("shows both sides when both failed", () => {
    const text = describeCompareError(result("Can't reach database server at `x`", "Code: `1146`. Table doesn't exist"));
    expect(text).toContain("Master: เชื่อมต่อเครื่องไม่ได้");
    expect(text).toContain("Replica: ไม่พบตารางนี้");
  });

  it("explains the 60 second cap", () => {
    expect(describeCompareError(result("Code: `1969`. Query execution was interrupted (max_statement_time exceeded)", null))).toContain("60 วินาที");
  });

  it("keeps an unknown error as the short sanitized text", () => {
    expect(describeCompareError(result("something odd", null))).toBe("Master: something odd");
  });

  it("returns null when neither side failed", () => {
    expect(describeCompareError(result(null, null))).toBeNull();
  });
});
