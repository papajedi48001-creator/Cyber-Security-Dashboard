import { expect, test } from "@playwright/test";
import { storageFile } from "./env";

test("the layout chosen on the Overview page applies to every page", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: storageFile("admin") })).newPage();
  await page.goto("/overview");
  const picker = page.getByRole("group", { name: "รูปแบบการแสดงผล" });
  await expect(picker.getByRole("radio", { name: "แถบเมนู" })).toBeChecked();

  await picker.getByRole("radio", { name: "แผงคู่" }).check();
  await expect(page.locator(".shell.layout-split")).toBeVisible();

  await page.goto("/duo");
  const modules = page.getByRole("navigation", { name: "โมดูล" });
  await expect(modules.getByRole("link", { name: /Duo/ })).toHaveAttribute("aria-current", "page");
  // Duo has never been checked in a fresh run or is current: either way the light carries a label, never a bare dot.
  await expect(modules.getByRole("img").first()).toHaveAttribute("aria-label", /.+/);

  await page.goto("/settings/users");
  await expect(page.getByRole("navigation", { name: "ตั้งค่าระบบ" }).getByRole("link", { name: "ผู้ใช้และสิทธิ์" })).toHaveAttribute("aria-current", "page");

  await page.goto("/overview");
  await page.getByRole("group", { name: "รูปแบบการแสดงผล" }).getByRole("radio", { name: "แถบเมนู" }).check();
  await expect(page.locator(".shell.layout-split")).toHaveCount(0);
  await page.goto("/duo");
  await expect(page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: /Duo/ })).toBeVisible();
});
