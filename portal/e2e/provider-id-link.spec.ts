// Provider ID Login (ADR 0012) end to end, against a fake Membership Portal with synthetic member IDs.
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { totpAt } from "../src/lib/auth/totp";
import { E2E_ENV, E2E_TOTP_SECRETS, E2E_USERS, storageFile } from "./env";
import { startFakeMembershipPortal, type FakeMembershipPortal } from "./fake-membership-portal";

const memberId = `e2e-member-${Date.now().toString(36)}`;
const newMemberId = `e2e-new-${Date.now().toString(36)}`;
const newUsername = `e2e.new.${Date.now().toString(36)}`;
const prisma = new PrismaClient({ datasources: { db: { url: E2E_ENV.DATABASE_URL } } });
let membership: FakeMembershipPortal;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  membership = await startFakeMembershipPortal("http://localhost:3100");
  await prisma.providerIdSetting.deleteMany();
  await prisma.externalIdentity.deleteMany({ where: { user: { username: E2E_USERS.opB.username } } });
});

test.afterAll(async () => {
  await prisma.providerIdSetting.deleteMany();
  await prisma.externalIdentity.deleteMany({ where: { subject: memberId } });
  await prisma.accessRequest.deleteMany({ where: { subject: newMemberId } });
  await prisma.user.deleteMany({ where: { username: newUsername } });
  await prisma.$disconnect();
  await membership.close();
});

test("hides Provider ID Login until it is enabled", async ({ page, request }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "เข้าสู่ระบบด้วย Provider ID" })).toHaveCount(0);
  expect((await request.get("/login/provider-id/start", { maxRedirects: 0 })).status()).toBe(404);
});

test("a pending MFA page without a challenge sends the user back to login", async ({ page }) => {
  await page.goto("/login/mfa");
  await expect(page).toHaveURL(/\/login$/);
});

test.describe("as Security Administrator", () => {
  test.use({ storageState: storageFile("admin") });

  test("configures Provider ID like the other hospital systems and tests the connection", async ({ page }) => {
    await page.goto("/settings/provider-id");
    await expect(page.getByLabel("Callback URL")).toHaveValue(`${E2E_ENV.PORTAL_BASE_URL}/login/provider-id/callback`);
    await page.getByLabel("ที่อยู่ portal").fill(membership.issuer);
    await page.getByLabel("Client ID").fill(membership.clientId);
    await page.getByLabel("ใบรับรอง CA ของ portal").fill(membership.caCertPem);
    await page.getByRole("button", { name: "ทดสอบติดต่อ portal" }).click();
    await expect(page.getByText(/ติดต่อ portal ได้/)).toBeVisible();
    // The typed values survive the test.
    await expect(page.getByLabel("ที่อยู่ portal")).toHaveValue(membership.issuer);

    await page.getByRole("button", { name: "สร้าง secret ใหม่" }).click();
    await expect(page.getByText("แสดงครั้งเดียว")).toBeVisible();

    await page.getByLabel("เปิดใช้").check();
    await page.getByLabel("Client secret", { exact: true }).fill(membership.clientSecret);
    await page.getByRole("button", { name: "บันทึก" }).click();
    await expect(page.getByText("บันทึกแล้ว")).toBeVisible();
    await page.reload();
    await expect(page.getByText("พร้อมใช้งาน")).toBeVisible();
  });
});

test.describe("as Security Operator", () => {
  test.use({ storageState: storageFile("opB"), ignoreHTTPSErrors: true });

  test("links their own Provider ID from My account", async ({ page }) => {
    membership.signInAs(memberId);
    await page.goto("/account");
    await expect(page.getByText("ยังไม่ได้ผูก Provider ID")).toBeVisible();
    await page.getByRole("link", { name: "ผูก Provider ID" }).click();
    await expect(page).toHaveURL(/\/account\?provider_id=linked$/);
    await expect(page.getByText("ผูกกับ Provider ID ผ่าน portal แล้ว")).toBeVisible();
  });
});

test("signs in with Provider ID and the Portal TOTP code", async ({ browser }) => {
  membership.signInAs(memberId);
  // Setup used this user's current TOTP step; clear it so the code below is not a replay.
  await prisma.user.update({ where: { username: E2E_USERS.opB.username }, data: { lastTotpStep: null } });
  const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "192.0.2.10" }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "เข้าสู่ระบบด้วย Provider ID" }).click();
  await expect(page).toHaveURL(/\/login\/mfa$/);
  await page.getByLabel("รหัส MFA 6 หลัก").fill(totpAt(E2E_TOTP_SECRETS.opB, new Date()));
  await page.getByRole("button", { name: "ยืนยัน" }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByText(E2E_USERS.opB.displayName)).toBeVisible();
  await context.close();
});

test("turns a first sign-in into an access request", async ({ browser }) => {
  membership.signInAs(newMemberId);
  const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "192.0.2.10" }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "เข้าสู่ระบบด้วย Provider ID" }).click();
  await expect(page).toHaveURL(/provider_id=access_requested/);
  await expect(page.getByText("ส่งคำขอเข้าใช้งานแล้ว")).toBeVisible();
  await page.getByRole("link", { name: "เข้าสู่ระบบด้วย Provider ID" }).click();
  await expect(page).toHaveURL(/provider_id=access_pending/);
  await context.close();
});

test.describe("as Security Administrator, approving", () => {
  test.use({ storageState: storageFile("admin") });

  test("approves the request with a role and turns Portal MFA off", async ({ page }) => {
    await page.goto("/settings/users");
    const request = page.getByRole("form", { name: "คำขอของ E2E Member" });
    await request.getByLabel("ชื่อผู้ใช้").fill(newUsername);
    await request.getByLabel("บทบาท").selectOption("SECURITY_OPERATOR");
    await request.getByRole("button", { name: "อนุมัติ" }).click();
    await expect(page.getByRole("row").filter({ hasText: newUsername })).toContainText("ผูกแล้ว");

    await page.goto("/settings/provider-id");
    await page.getByLabel("ถามรหัส MFA ของ Portal").uncheck();
    await expect(page.getByText("เครื่องที่ใช้ร่วมกันต้องออกจากระบบ portal")).toBeVisible();
    await page.getByRole("button", { name: "บันทึก" }).click();
    await expect(page.getByText("บันทึกแล้ว")).toBeVisible();
  });
});

test("signs the approved member straight in when Portal MFA is off", async ({ browser }) => {
  membership.signInAs(newMemberId);
  const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "192.0.2.10" }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "เข้าสู่ระบบด้วย Provider ID" }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByText("E2E Member")).toBeVisible();
  await context.close();
});

test.describe("as Security Administrator, afterwards", () => {
  test.use({ storageState: storageFile("admin") });

  test("sees the link and removes it", async ({ page }) => {
    await page.goto("/settings/users");
    const row = page.getByRole("row").filter({ hasText: E2E_USERS.opB.username });
    await expect(row.getByText("ผูกแล้ว")).toBeVisible();
    await row.getByRole("button", { name: "ยกเลิกการผูก" }).click();
    await expect(row.getByText("ยังไม่ผูก")).toBeVisible();
  });
});
