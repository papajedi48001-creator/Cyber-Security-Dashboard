import { expect, test } from "@playwright/test";
import { storageFile } from "./env";

const job = `e2e-backup-${Date.now().toString(36)}`;
/** datetime-local value in Bangkok time, `hoursAgo` before now, so the evidence stays within its 24-hour round. */
const bangkokInput = (hoursAgo: number) => new Date(Date.now() + (7 - hoursAgo) * 3_600_000).toISOString().slice(0, 16);

test("backup success stays unconfirmed until a separate restore test passes", async ({ browser }) => {
  const admin = await (await browser.newContext({ storageState: storageFile("admin") })).newPage();
  await admin.goto("/backups?tab=record");
  await admin.getByLabel("ชื่องาน (A-Z a-z 0-9 . _ -)").fill(job);
  await admin.getByRole("button", { name: "เพิ่มงาน" }).click();
  await expect(admin.getByRole("status")).toHaveText("บันทึกแล้ว");
  const row = (page: typeof admin) => page.getByRole("row").filter({ hasText: job });
  await admin.goto("/backups");
  await expect(row(admin)).toContainText("ไม่มีข้อมูล");

  const operator = await (await browser.newContext({ storageState: storageFile("opA") })).newPage();
  await operator.goto("/backups?tab=record");
  await expect(operator.getByRole("button", { name: "เพิ่มงาน" })).toHaveCount(0);
  const evidenceForm = operator.locator("form").filter({ hasText: "บันทึกผล backup" });
  await evidenceForm.getByLabel("งาน").selectOption(job);
  await evidenceForm.getByLabel("เสร็จเมื่อ (เวลาไทย)").fill(bangkokInput(2));
  await evidenceForm.getByRole("button", { name: "บันทึกผล backup" }).click();
  await expect(operator.getByRole("status")).toHaveText("บันทึกแล้ว");
  await operator.goto("/backups");
  await expect(row(operator)).toContainText("สำรองตามรอบ");
  await expect(row(operator)).toContainText("ยังไม่ยืนยันการกู้คืน");

  await operator.goto("/backups?tab=record");
  const restoreForm = operator.locator("form").filter({ hasText: "บันทึกผลทดสอบกู้คืน" });
  await restoreForm.getByLabel("งาน").selectOption(job);
  await restoreForm.getByLabel("ทดสอบเมื่อ (เวลาไทย)").fill(bangkokInput(1));
  await restoreForm.getByLabel("อ้างอิงหลักฐาน (ชื่อไฟล์/ที่เก็บ)").fill("restore-test-e2e.pdf");
  await restoreForm.getByRole("button", { name: "บันทึกผลทดสอบกู้คืน" }).click();
  await expect(operator.getByRole("status")).toHaveText("บันทึกแล้ว");
  await operator.goto("/backups");
  await expect(row(operator)).toContainText("ทดสอบกู้คืนผ่าน");
  await expect(operator.getByRole("button", { name: /กู้คืนทันที|ลบ|restore/i })).toHaveCount(0);
});

test("GDCC replica is never shown as healthy when monitoring is not configured", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("opA") })).newPage();
  await page.goto("/backups?tab=replica");
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "Replica ฐานข้อมูล Portal ที่ GDCC" }) });
  await expect(card).toContainText("ยังไม่ได้ตั้งค่า");
  await expect(card).not.toContainText("ทำงานปกติ");
  await expect(page.getByRole("button", { name: /promote|สลับ|failover/i })).toHaveCount(0);
});

test("Executive Viewer cannot open Backup Evidence", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("exec") })).newPage();
  await page.goto("/backups");
  await expect(page).toHaveURL(/\/forbidden$/);
});

test("the upload history lists recorded evidence across jobs", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("opA") })).newPage();
  await page.goto("/backups?tab=history");
  await expect(page.getByRole("heading", { name: "ประวัติการอัปโหลด" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: job }).first()).toContainText("สำเร็จ");
});

test("Backup VM space shows the GDCC report with its time, or waits for one", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("opA") })).newPage();
  await page.goto("/backups");
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "พื้นที่บน Backup VM" }) });
  await expect(card).toContainText("เริ่มลบ");
  // The e2e run configures a GDCC status file, so the card names the report time; without one it says รอข้อมูล.
  await expect(card).toContainText(/รายงานเมื่อ|รอข้อมูล/);
});
