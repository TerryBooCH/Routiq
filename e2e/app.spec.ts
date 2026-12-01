import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addPlaceManually, pw, register } from "./helpers";

test.describe.configure({ mode: "serial" });

// Tests after the first share one signed-in browser session (as a real user would).
let page: Page; let ctx: BrowserContext;
test.beforeAll(async ({ browser }) => { ctx = await browser.newContext(); page = await ctx.newPage(); await register(page, "Shared User"); });
test.afterAll(async () => { await ctx.close(); });

let email: string;
test("1. user can register, log out and log in", async ({ page }) => {
  email = await register(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("worth your time");
  await page.getByRole("button", { name: "Account menu" }).hover();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/login/);
  await page.fill("input[name=email]", `nobody-${Date.now()}@test.local`); await page.fill("input[name=password]", "wrongwrongwrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await page.fill("input[name=email]", email); await page.fill("input[name=password]", pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("/");
});

test("unauthenticated users are redirected to login", async ({ browser }) => {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto("/trips"); await p.waitForURL(/login/); await ctx.close();
});

test("2-5. add places manually, tag them, detect duplicates and merge", async () => {
  await addPlaceManually(page, "Senso-ji", "35.7148, 139.7967", ["Must Visit", "Cultural", "Historical"]);
  await expect(page.getByText("Saved to My Places")).toBeVisible();
  await page.goto("/places"); await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible();
  await expect(page.getByTestId("place-card").getByText("Must Visit")).toBeVisible();
  // duplicate
  await addPlaceManually(page, "senso-ji", "35.7149, 139.7968", ["Scenic"]);
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText("looks like a place you already have")).toBeVisible();
  await dlg.getByRole("button", { name: "Merge into this" }).click();
  await expect(page.getByText("Merged into existing place")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /senso-ji/i })).toHaveCount(1);
  await expect(page.getByLabel("Tag", { exact: true }).locator("option", { hasText: "Scenic" })).toHaveCount(1); // merged tag is now on the single record
  // filter by tag
  await page.getByLabel("Tag", { exact: true }).selectOption("Cultural");
  await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible();
  await addPlaceManually(page, "Meiji Jingu", "35.6764, 139.6993");
  await page.goto("/places"); await page.waitForLoadState("networkidle"); await expect(page.getByRole("heading", { name: "Meiji Jingu" })).toBeVisible();
});

test("6. collections", async () => {
  await page.goto("/places"); await page.waitForLoadState("networkidle"); await page.getByRole("tab", { name: "Collections" }).click();
  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Japan Winter 2026"); await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Japan Winter 2026/ }).click();
  await page.getByRole("button", { name: "Add places" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Senso-ji/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible();
});

test("7-8. mark visited and record multiple visits", async () => {
  await page.goto("/places"); await page.waitForLoadState("networkidle"); await page.getByRole("link", { name: "Senso-ji" }).first().click();
  for (const [date, text] of [["2026-01-10", "First trip, amazing"], ["2026-02-20", "Second time"]]) {
    await page.getByRole("button", { name: "Log visit" }).first().click();
    const d = page.getByRole("dialog"); await d.locator("input[type=date]").fill(date);
    await d.getByRole("button", { name: "5 stars" }).click(); await d.getByPlaceholder("What was it like?").fill(text);
    await d.getByRole("button", { name: "Save visit" }).click(); await expect(page.getByText("Visit recorded")).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: /Visits/ })).toContainText("2");
  await expect(page.getByText("First trip, amazing")).toBeVisible(); await expect(page.getByText("Second time")).toBeVisible();
  await expect(page.getByRole("button", { name: "Visited", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("9-14. trip, itinerary stops, drag/keyboard reorder, conflicts, routes", async () => {
  await page.goto("/trips"); await page.waitForLoadState("networkidle"); await page.getByRole("button", { name: "New trip" }).first().click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Trip name").fill("Tokyo Sprint"); await d.locator("label", { hasText: "Country" }).locator("select").selectOption("JP");
  await d.locator("input[type=date]").first().fill("2026-12-21"); await d.locator("input[type=date]").nth(1).fill("2026-12-23");
  await d.getByRole("button", { name: "Create trip" }).click();
  await page.waitForURL(/\/trips\/.+/);
  await expect(page.getByTestId("day-row")).toHaveCount(3); // one table row per date
  for (const n of ["Senso-ji", "Meiji Jingu"]) {
    await page.getByTestId("add-stop").first().click();
    await page.getByRole("dialog").getByLabel("Search saved places").fill(n);
    await page.getByTestId("pick-place").filter({ hasText: n }).first().click();
    await expect(page.getByTestId("stop").filter({ hasText: n })).toBeVisible();
  }
  // city + hotel for the night live in the left column
  await page.getByLabel("City for day 1").fill("Tokyo"); await page.getByLabel("Hotel for day 1").fill("Hotel Gracery"); await page.getByLabel("Hotel for day 1").press("Enter");
  await page.getByRole("button", { name: "More day actions" }).first().click(); await page.getByRole("button", { name: "Add meal break" }).click();
  await expect(page.getByTestId("stop")).toHaveCount(3);
  // a free-text line can be typed straight into the day
  await page.getByTestId("add-line").first().fill("Check in at hotel"); await page.getByTestId("add-line").first().press("Enter");
  await expect(page.getByTestId("stop")).toHaveCount(4);
  // routes between stops (travel leg with a real value, labelled as estimate without Google)
  await expect(page.getByTestId("leg").first()).toContainText(/min/);
  await expect(page.getByTestId("leg").first()).toContainText(/estimate|Google Routes/);
  // reorder with keyboard (dnd-kit): move first stop down
  const first = await page.getByTestId("stop").first().locator("h3, a, input").first().innerText().catch(() => "");
  const handle = page.getByRole("button", { name: /Drag to reorder/ }).first();
  await handle.focus(); await page.keyboard.press("Space"); await page.waitForTimeout(300); await page.keyboard.press("ArrowDown"); await page.waitForTimeout(300); await page.keyboard.press("Space");
  await expect(page.getByTestId("stop").first()).not.toContainText(first || "zzz-none", { timeout: 15_000 });
  // pin overlapping times -> conflict detected
  const times = page.getByLabel(/Arrival time for/);
  await times.nth(0).fill("10:00"); await times.nth(0).press("Enter"); await times.nth(1).fill("10:15"); await times.nth(1).press("Enter");
  await expect(page.getByTestId("issues").first()).toContainText(/conflict/i, { timeout: 15_000 });
  await page.getByTestId("issues").first().getByRole("button").first().click();
  await expect(page.getByTestId("issues").first()).toContainText(/Overlap|starts at|Only/i);
  // optimise is a proposal, not an automatic change
  await page.getByRole("button", { name: "More day actions" }).first().click(); await page.getByTestId("optimise").first().click();
  await expect(page.getByRole("dialog")).toContainText("Nothing has changed yet");
  await page.getByRole("button", { name: "Discard" }).click();
});

test("17. expenses and 18. statistics", async () => {
  await page.goto("/trips"); await page.waitForLoadState("networkidle"); await page.getByTestId("trip-card").first().click();
  await page.getByRole("tab", { name: "Expenses" }).click();
  await page.getByLabel("Description").fill("Ramen"); await page.getByLabel("Amount").fill("25"); await page.getByLabel("Currency").selectOption("SGD");
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByTestId("expense-total")).toHaveText("25");
  await expect(page.getByTestId("expense-row")).toContainText("Ramen");
  await page.goto("/stats"); await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("kpi-Places visited")).toHaveText("1");
  await expect(page.getByTestId("kpi-Trips")).toHaveText("1");
  await expect(page.getByTestId("kpi-Countries")).toHaveText("0"); // manual places have no country and the trip is still planning: nothing is invented
  await page.getByRole("tab", { name: "Spending" }).click(); await expect(page.getByTestId("expense-total")).toHaveText("25");
});

test("journal, map, settings, assistant degrade gracefully; data persists on reload", async () => {
  await page.goto("/journal"); await page.waitForLoadState("networkidle"); await page.getByRole("button", { name: "New entry" }).first().click();
  await page.getByRole("dialog").getByLabel("Title").fill("Temple morning"); await page.getByRole("dialog").getByLabel("Story").fill("Incense and rain.");
  await page.getByRole("dialog").getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("Temple morning")).toBeVisible(); await page.getByLabel("Search journal").fill("incense"); await expect(page.getByText("Temple morning")).toBeVisible();
  await page.getByLabel("Search journal").fill("zzzz"); await expect(page.getByText("No matches")).toBeVisible();
  await page.goto("/map"); await page.waitForLoadState("networkidle"); await expect(page.getByRole("heading", { name: "My Map" })).toBeVisible(); await expect(page.getByText(/Online map tiles are switched off|Interactive map/)).toBeVisible();
  await page.goto("/assistant"); await page.waitForLoadState("networkidle"); await expect(page.getByText("No AI provider configured")).toBeVisible();
  await page.goto("/"); await page.waitForLoadState("networkidle"); await expect(page.getByText(/Nearby places unavailable|Showing the default location/).first()).toBeVisible();
  await page.reload(); await page.goto("/places"); await page.waitForLoadState("networkidle"); await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible();
});

test("keyboard command palette (Ctrl+K) finds places", async () => {
  await page.goto("/"); await page.waitForLoadState("networkidle"); await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("textbox", { name: "Search" }).fill("meiji"); await expect(page.getByRole("option", { name: /Meiji Jingu/ })).toBeVisible();
  await page.keyboard.press("Enter"); await page.waitForURL(/\/places\/.+/); await expect(page.getByRole("heading", { level: 1 })).toContainText("Meiji Jingu");
});

test("offline: previously opened places and trips remain readable (service worker cache)", async () => {
  await page.goto("/places"); await page.waitForLoadState("networkidle"); await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible();
  await page.goto("/trips"); await page.waitForLoadState("networkidle"); await expect(page.getByTestId("trip-card").first()).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); await page.waitForTimeout(800); // let the worker take control and refresh its caches
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("trip-card").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Offline — showing cached travel data/)).toBeVisible();
  await page.goto("/places"); await page.waitForLoadState("networkidle"); await expect(page.getByRole("heading", { name: "Senso-ji" })).toBeVisible({ timeout: 15_000 });
  await ctx.setOffline(false);
});
