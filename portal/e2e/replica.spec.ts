import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { E2E_ENV, storageFile } from "./env";

// Synthetic reports only: names, sizes and counts, no row data.
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const master = () => ({
  format: "db-replica-report/v1",
  pair: "hos-e2e",
  side: "master",
  host: "e2e-master",
  generated_at: now(),
  binlog: { file: "mysql-bin.000042", position: 9000, gtid_binlog_pos: "0-1-900", files: 4, total_bytes: 400000 },
  databases: [
    { name: "hos", bytes: 2_000_000_000, tables: 120 },
    { name: "hos_extra", bytes: 1000, tables: 1 },
  ],
});
const replica = () => ({
  format: "db-replica-report/v1",
  pair: "hos-e2e",
  side: "replica",
  host: "e2e-replica",
  generated_at: now(),
  replication: {
    connection: "hosxp",
    io_running: true,
    sql_running: true,
    seconds_behind_master: 2,
    gtid_io_pos: "0-1-900",
    gtid_slave_pos: "0-1-899",
    last_errno: 0,
    last_error: "",
    master_log_file: "mysql-bin.000042",
    read_master_log_pos: 9000,
    relay_master_log_file: "mysql-bin.000042",
    exec_master_log_pos: 8800,
  },
  replicated_databases: ["hos"],
  databases: [{ name: "hos", bytes: 1_990_000_000, tables: 120 }],
  disk: { used_bytes: 3_000_000_000, total_bytes: 10_000_000_000 },
});

test("the Replica Reporter endpoint refuses a wrong token and accepts a valid report", async ({ request }) => {
  const url = "/api/replica-reports";
  expect((await request.post(url, { data: master(), headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
  expect((await request.post(url, { data: { format: "x" }, headers: { authorization: `Bearer ${E2E_ENV.REPLICA_REPORT_TOKEN}` } })).status()).toBe(400);
  for (const body of [master(), replica()]) {
    const response = await request.post(url, { data: body, headers: { authorization: `Bearer ${E2E_ENV.REPLICA_REPORT_TOKEN}` } });
    expect(response.status()).toBe(200);
  }
});

test("the MariaDB Replica page compares master and replica from the reports", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("admin") })).newPage();
  await page.goto("/settings/modules");
  const row = page.getByRole("row").filter({ hasText: "MariaDB Replica" });
  const enable = row.getByRole("button", { name: "เปิดโมดูล" });
  if (await enable.count()) await enable.click();
  await expect(row.getByRole("button", { name: "ปิดโมดูล" })).toBeVisible();

  await page.goto("/replica");
  const pair = page.getByRole("region", { name: /คู่ hos-e2e/ });
  await expect(pair.getByRole("heading", { name: /ทำงานปกติ/ })).toBeVisible();
  await expect(pair.getByText("99.5%")).toBeVisible();
  await expect(pair.getByRole("row").filter({ hasText: "hos_extra" })).toContainText("ไม่ได้ทำสำเนา");
  await expect(pair.getByRole("row").filter({ has: page.getByRole("cell", { name: "hos", exact: true }) })).toContainText("ตรงกัน");
  await page.screenshot({ path: "test-results/replica-page.png", fullPage: true });
});

// Synthetic pairs and counts; the secrets are never opened because the worker does not run here.
test("the comparison head pictures each replica with an honest light, and follows the order dragged in settings", async ({ browser }) => {
  const prisma = new PrismaClient({ datasources: { db: { url: E2E_ENV.DATABASE_URL } } });
  const at = new Date();
  const old = new Date(at.getTime() - 24 * 3600_000);
  const side = { masterHost: "192.0.2.1", masterPort: 3306, masterUser: "u", masterSecretEnc: "-", replicaPort: 3306, replicaUser: "u", replicaSecretEnc: "-" };
  const pairs = [
    { id: "e2e-pair-1", name: "E2E >> Replica1", replicaHost: "10.0.0.2", checkedAt: at, error: null },
    { id: "e2e-pair-2", name: "E2E >> GDCC Replica", replicaHost: "host.docker.internal", checkedAt: old, error: null },
    { id: "e2e-pair-3", name: "E2E >> Replica2", replicaHost: "10.0.0.3", checkedAt: at, error: "max_statement_time exceeded" },
  ];
  const ids = pairs.map((p) => p.id);
  const clear = async () => {
    await prisma.tableCompareResult.deleteMany({ where: { pairId: { in: ids } } });
    await prisma.tableComparePair.deleteMany({ where: { id: { in: ids } } });
  };
  try {
    await clear();
    for (const [i, { checkedAt, error, ...p }] of pairs.entries()) {
      const createdAt = new Date(at.getTime() + i);
      await prisma.tableComparePair.create({
        data: { ...side, ...p, tables: "hos.a\nhos.ipt", intervalMinutes: 60, enabled: true, lastRunAt: checkedAt, createdAt, updatedAt: createdAt, updatedBy: "e2e" },
      });
      for (const tableName of ["hos.a", "hos.ipt"]) {
        const failed = tableName === "hos.ipt" ? error : null;
        await prisma.tableCompareResult.create({ data: { pairId: p.id, tableName, masterRows: 1000, replicaRows: failed ? null : 1000, replicaError: failed, checkedAt } });
      }
    }
    const page = await (await browser.newContext({ storageState: storageFile("admin") })).newPage();
    await page.goto("/replica");
    const head = (name: string) => page.getByRole("columnheader").filter({ hasText: name });
    await expect(head("Replica1")).toHaveAttribute("title", "ตรงกันทุกตาราง");
    await expect(head("GDCC")).toHaveAttribute("title", /ไม่ทราบ/);
    await expect(head("Replica2")).toHaveAttribute("title", /อ่านไม่ได้/);
    await expect(page.getByRole("columnheader").locator("svg")).toHaveCount(5);
    await expect(page.getByRole("cell", { name: "hos.ipt ผู้ป่วยใน (IPD)" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "hos.a", exact: true })).toBeVisible();
    // Every picture stands over its own column: names to the left, numbers to the right, results in the middle.
    const edges = (sel: string) =>
      page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, mid: (r.left + r.right) / 2 })));
    const pictures = await edges(".rb-matrix-head svg");
    const nameText = (await edges(".rb-matrix-row:nth-child(2) > .rb-table"))[0]!;
    const numberText = (await edges(".rb-matrix-row:nth-child(2) > .rb-num"))[0]!;
    expect(Math.abs(pictures[0]!.left + 9 - (nameText.left + 18))).toBeLessThan(2);
    expect(Math.abs(pictures[1]!.right - 13 - (numberText.right - 12))).toBeLessThan(2);
    const results = await edges(".rb-matrix-row:nth-child(2) .rb-cell-main");
    expect(results).toHaveLength(3);
    results.forEach((r, i) => expect(Math.abs(r.mid - pictures[i + 2]!.mid)).toBeLessThan(2));
    await page.getByRole("region", { name: "เทียบตาราง master / replica" }).screenshot({ path: "test-results/compare-head.png" });

    // Drag the last pair above the first; the order is saved on the server and used on the module page.
    const headNames = async () => (await page.getByRole("columnheader").allInnerTexts()).filter((t) => t.includes("E2E >>")).map((t) => t.split("\n")[0]);
    const cards = page.locator(".pair-card h2").filter({ hasText: "E2E >>" });
    const handle = (name: string) => page.getByRole("button", { name: `จัดลำดับ E2E >> ${name}` });
    await page.goto("/settings/table-compare");
    await handle("Replica2").scrollIntoViewIfNeeded();
    const from = (await handle("Replica2").boundingBox())!;
    await page.mouse.move(from.x + 10, from.y + 10);
    await page.mouse.down();
    // Record how the page scrolls during the drag; it must only go up, never jump when two cards swap.
    await page.evaluate(() => {
      const w = window as unknown as { scrolls: number[] };
      w.scrolls = [window.scrollY];
      window.addEventListener("scroll", () => w.scrolls.push(window.scrollY));
    });
    // Hold near the top edge: the page scrolls by itself until the card passes the first pair.
    await page.mouse.move(from.x + 12, 40, { steps: 5 });
    await expect(async () => {
      const box = async (card: string) => (await page.locator(card).filter({ hasText: "E2E >>" }).first().boundingBox())!.y;
      const dragged = (await page.locator(".pair-card.dragging").boundingBox())!.y;
      expect(dragged).toBeLessThan(await box(".pair-card:not(.dragging)"));
    }).toPass({ timeout: 5000 });
    const scrolls = await page.evaluate(() => (window as unknown as { scrolls: number[] }).scrolls);
    expect(scrolls.filter((y, i) => i > 0 && y > scrolls[i - 1]! + 1)).toEqual([]);
    await page.screenshot({ path: "test-results/pair-dragging.png" });
    await page.mouse.up();
    await expect(page.getByText("บันทึกลำดับแล้ว")).toBeVisible();
    await expect(cards).toHaveText(["E2E >> Replica2", "E2E >> Replica1", "E2E >> GDCC Replica"]);
    await page.goto("/replica");
    expect(await headNames()).toEqual(["E2E >> Replica2", "E2E >> Replica1", "E2E >> GDCC Replica"]);

    // The same with the keyboard.
    await page.goto("/settings/table-compare");
    await handle("GDCC Replica").press("ArrowUp");
    await expect(page.getByText("บันทึกลำดับแล้ว")).toBeVisible();
    await page.reload();
    await expect(cards).toHaveText(["E2E >> Replica2", "E2E >> GDCC Replica", "E2E >> Replica1"]);
  } finally {
    await clear();
    await prisma.$disconnect();
  }
});
