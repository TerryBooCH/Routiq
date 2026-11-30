import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, register } from "./helpers";

test("20. mobile layout: bottom nav, no overflow, key screens usable", async ({ page }) => {
  await register(page);
  await expect(page.getByRole("navigation", { name: "Primary mobile" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary", exact: true })).toBeHidden();
  await expectNoHorizontalScroll(page);
  for (const [label, url] of [["Places", "/places"], ["Trips", "/trips"], ["Map", "/map"], ["Assistant", "/assistant"], ["Explore", "/"]] as const) {
    await page.getByRole("navigation", { name: "Primary mobile" }).getByRole("link", { name: label }).click();
    await page.waitForURL(url); await page.waitForTimeout(400); await expectNoHorizontalScroll(page);
  }
  // quick save from the mobile header
  await page.getByRole("button", { name: /Add place/ }).first().click();
  const dlg = page.getByRole("dialog"); await dlg.getByRole("tab", { name: /Manual/ }).click();
  await dlg.getByLabel("Name").fill("Mobile Cafe"); await dlg.getByPlaceholder("35.6586, 139.7454").fill("1.3, 103.8"); await dlg.getByRole("button", { name: "Continue" }).click(); await dlg.getByRole("button", { name: "Save place" }).click();
  await expect(page.getByText("Saved to My Places")).toBeVisible();
  await page.getByRole("button", { name: "More" }).click(); await page.getByRole("link", { name: "Settings" }).click(); await page.waitForURL("/settings"); await expectNoHorizontalScroll(page);
  // trip builder usable on a phone
  await page.goto("/trips"); await page.waitForLoadState("networkidle"); await page.getByRole("button", { name: "New trip" }).first().click();
  const d = page.getByRole("dialog"); await d.getByLabel("Trip name").fill("Phone Trip"); await d.locator("input[type=date]").first().fill("2026-12-01"); await d.getByRole("button", { name: "Create trip" }).click();
  await page.waitForURL(/\/trips\/.+/); await page.getByTestId("add-stop").click(); await page.getByRole("dialog").getByLabel("Search saved places").fill("Mobile");
  await page.getByTestId("pick-place").first().click(); await expect(page.getByTestId("stop")).toHaveCount(1); await expectNoHorizontalScroll(page);
});
