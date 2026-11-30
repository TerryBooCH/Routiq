import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { BUCKETS, BUCKET_IDS, BudgetError, reserve, sanitise, saveSettings, usageSummary, defaultSettings } from "@/lib/google-budget";
import { GoogleError, geocode, nearbySearch, textSearch, placeDetails, routeMatrix, computeRoute, fetchPhoto } from "@/lib/google";

// SAFETY: every test here stubs global fetch. No request ever leaves the process and no real Google key is used.
const realFetch = globalThis.fetch;
const fakeFetch = vi.fn();
beforeEach(async () => {
  fakeFetch.mockReset(); vi.stubGlobal("fetch", fakeFetch);
  process.env.GOOGLE_MAPS_SERVER_KEY = "FAKE-TEST-KEY-NOT-REAL"; delete process.env.GOOGLE_PHOTOS;
  await db.googleUsage.deleteMany(); await db.appSetting.deleteMany({ where: { key: "google" } });
});
afterAll(async () => { vi.unstubAllGlobals(); globalThis.fetch = realFetch; delete process.env.GOOGLE_MAPS_SERVER_KEY; await db.googleUsage.deleteMany(); await db.appSetting.deleteMany({ where: { key: "google" } }); });

const placesReply = (n = 1) => new Response(JSON.stringify({ places: Array.from({ length: n }, (_, i) => ({ id: `ChIJfake${i}1234567`, displayName: { text: `P${i}` }, location: { latitude: 1, longitude: 2 }, rating: 4.5, userRatingCount: 100 })) }), { status: 200 });

describe("settings are clamped so they can never exceed the free tier", () => {
  it("defaults are below 90% of every free cap and the daily cap never exceeds the monthly cap", () => {
    const d = defaultSettings();
    for (const b of BUCKET_IDS) { expect(d.limits[b].monthly).toBeLessThanOrEqual(Math.floor(BUCKETS[b].free * 0.9)); expect(d.limits[b].daily).toBeLessThanOrEqual(d.limits[b].monthly); }
  });
  it("user-supplied values are clamped, negatives/NaN handled", () => {
    const s = sanitise({ limits: { places_search: { monthly: 999999, daily: 999999 }, routes: { monthly: -5 }, geocode: { monthly: Number.NaN as number } } });
    expect(s.limits.places_search.monthly).toBe(900); expect(s.limits.places_search.daily).toBe(900); expect(s.limits.routes.monthly).toBe(0);
    expect(s.limits.geocode.monthly).toBe(BUCKETS.geocode.defaultMonthly);
  });
});

describe("ledger reserve()", () => {
  it("counts calls and refuses at the daily and monthly limits, recording blocked attempts", async () => {
    await saveSettings({ limits: { places_search: { monthly: 5, daily: 3 } } });
    for (let i = 0; i < 3; i++) await reserve("places_search");
    await expect(reserve("places_search")).rejects.toMatchObject({ reason: "daily" });
    const u = (await usageSummary()).buckets.find((b) => b.id === "places_search")!;
    expect(u.usedMonth).toBe(3); expect(u.usedToday).toBe(3); expect(u.blocked).toBe(1);
  });
  it("monthly limit includes previous days; multi-unit reservations are all-or-nothing", async () => {
    await saveSettings({ limits: { matrix_elements: { monthly: 10, daily: 10 } } });
    const firstOfMonth = new Date().toISOString().slice(0, 8) + "01";
    const today = new Date().toISOString().slice(0, 10);
    if (firstOfMonth !== today) await db.googleUsage.create({ data: { day: firstOfMonth, bucket: "matrix_elements", count: 6 } });
    else await reserve("matrix_elements", 6);
    await expect(reserve("matrix_elements", 5)).rejects.toBeInstanceOf(BudgetError); // 6 + 5 > 10, nothing recorded
    expect((await usageSummary()).buckets.find((b) => b.id === "matrix_elements")!.usedMonth).toBe(6);
    await reserve("matrix_elements", 4);
  });
  it("concurrent reservations can't overshoot the limit", async () => {
    await saveSettings({ limits: { geocode: { monthly: 4, daily: 4 } } });
    const r = await Promise.allSettled(Array.from({ length: 12 }, () => reserve("geocode")));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(4);
    expect((await usageSummary()).buckets.find((b) => b.id === "geocode")!.usedMonth).toBe(4);
  });
  it("master switch blocks everything", async () => {
    await saveSettings({ enabled: false });
    await expect(reserve("routes")).rejects.toMatchObject({ reason: "disabled" });
  });
});

describe("Google client never contacts Google when blocked", () => {
  it("refuses without any network request once the limit is hit", async () => {
    await saveSettings({ limits: { places_search: { monthly: 1, daily: 1 } } });
    fakeFetch.mockResolvedValueOnce(placesReply());
    await textSearch("ramen");
    await expect(textSearch("sushi")).rejects.toMatchObject({ code: "quota" });
    await expect(nearbySearch({ lat: 1, lng: 2 }, 1000, ["restaurant"])).rejects.toBeInstanceOf(GoogleError);
    expect(fakeFetch).toHaveBeenCalledTimes(1); // the two refused calls never reached fetch
  });
  it("paused switch stops every API", async () => {
    await saveSettings({ enabled: false });
    await expect(geocode("Tokyo")).rejects.toMatchObject({ code: "quota" });
    await expect(placeDetails("ChIJabcdefghijk")).rejects.toMatchObject({ code: "quota" });
    await expect(computeRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "WALK")).rejects.toMatchObject({ code: "quota" });
    expect(fakeFetch).not.toHaveBeenCalled();
  });
  it("identical repeat requests are served from memory and not counted again", async () => {
    fakeFetch.mockResolvedValue(placesReply());
    await textSearch("cache me"); await textSearch("cache me"); await textSearch("cache me");
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    expect((await usageSummary()).buckets.find((b) => b.id === "places_search")!.usedMonth).toBe(1);
  });
  it("geocoding results are cached too", async () => {
    fakeFetch.mockResolvedValue(new Response(JSON.stringify({ status: "OK", results: [{ geometry: { location: { lat: 1, lng: 2 } }, formatted_address: "X", address_components: [] }] })));
    await geocode("Same City"); await geocode("same city");
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it("route matrix is billed per element (n×n) and capped at 10 points", async () => {
    fakeFetch.mockResolvedValue(new Response("[]"));
    await routeMatrix([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, { lat: 3, lng: 3 }], "WALK");
    expect((await usageSummary()).buckets.find((b) => b.id === "matrix_elements")!.usedMonth).toBe(9);
    await expect(routeMatrix(Array.from({ length: 11 }, () => ({ lat: 1, lng: 1 })), "WALK")).rejects.toMatchObject({ code: "bad_request" });
  });
  it("cost-sensitive request shape: no photos / editorial summary / website; no traffic-aware routing", async () => {
    fakeFetch.mockResolvedValue(placesReply());
    await textSearch("shape");
    const init = fakeFetch.mock.calls[0][1] as RequestInit; const mask = (init.headers as Record<string, string>)["X-Goog-FieldMask"];
    expect(mask).not.toMatch(/photos|editorialSummary|websiteUri/); expect(mask).toContain("places.rating");
    fakeFetch.mockResolvedValue(new Response(JSON.stringify({ routes: [{ duration: "600s", distanceMeters: 900 }] })));
    await computeRoute({ lat: 1, lng: 1 }, { lat: 1.01, lng: 1.01 }, "DRIVE");
    expect(String(fakeFetch.mock.calls[1][1].body)).not.toContain("TRAFFIC_AWARE");
  });
  it("photos are off by default and cost nothing", async () => {
    await expect(fetchPhoto("places/abc/photos/def")).rejects.toMatchObject({ code: "denied" });
    expect(fakeFetch).not.toHaveBeenCalled();
    expect((await usageSummary()).buckets.find((b) => b.id === "photos")!.usedMonth).toBe(0);
  });
  it("missing key never touches the ledger or the network", async () => {
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    await expect(textSearch("x")).rejects.toMatchObject({ code: "not_configured" });
    expect(fakeFetch).not.toHaveBeenCalled();
  });
});
