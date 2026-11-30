import { expect, type Page } from "@playwright/test";
export const pw = "correct-horse-battery";
export async function register(page: Page, name = "E2E User") {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e5)}@test.local`;
  await page.goto("/login");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.fill("input[name=name]", name); await page.fill("input[name=email]", email); await page.fill("input[name=password]", pw);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("/");
  await page.waitForLoadState("networkidle");
  return email;
}
export async function addPlaceManually(page: Page, name: string, coords: string, tags: string[] = []) {
  await page.getByRole("button", { name: /Add place/ }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("tab", { name: /Manual/ }).click();
  await dlg.getByLabel("Name").fill(name);
  await dlg.getByPlaceholder("35.6586, 139.7454").fill(coords);
  await dlg.getByRole("button", { name: "Continue" }).click();
  for (const t of tags) { await dlg.getByLabel("Add tag").fill(t); await dlg.getByLabel("Add tag").press("Enter"); }
  await dlg.getByRole("button", { name: "Save place" }).click();
}
export const expectNoHorizontalScroll = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
};
