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
