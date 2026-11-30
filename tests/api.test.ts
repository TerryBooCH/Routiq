import { describe, it, expect, beforeAll } from "vitest";
import { Client, newUser, BASE } from "./helpers";

let c: Client; let u: Awaited<ReturnType<typeof newUser>>;
beforeAll(async () => { u = await newUser("api"); c = u.c; });

describe("1. auth", () => {
  it("rejects unauthenticated API access", async () => { expect((await new Client().get("/api/places")).status).toBe(401); });
  it("rejects weak passwords and duplicate emails", async () => {
    expect((await new Client().post("/api/auth/register", { email: "x@y.zz", name: "x", password: "short" })).status).toBe(400);
    expect((await new Client().post("/api/auth/register", { email: u.email, name: "x", password: "another-long-password" })).status).toBe(409);
  });
  it("logs out and back in; wrong password fails", async () => {
    const d = new Client();
    expect((await d.post("/api/auth/login", { email: u.email, password: "nope-nope-nope" })).status).toBe(401);
    expect((await d.post("/api/auth/login", { email: u.email, password: u.password })).status).toBe(200);
    expect((await d.get("/api/auth/me")).json.email).toBe(u.email);
    await d.post("/api/auth/logout");
    expect((await d.get("/api/auth/me")).status).toBe(401);
  });
  it("blocks cross-origin mutations (CSRF)", async () => {
    const r = await c.req("POST", "/api/categories", { name: "Evil" }, { headers: { Origin: "https://evil.example" } });
    expect(r.status).toBe(403);
  });
  it("hashes passwords (not stored in plaintext)", async () => {
    const { db } = await import("@/lib/db");
    const row = await db.user.findUnique({ where: { email: u.email } });
    expect(row!.passwordHash).toMatch(/^\$2[aby]\$/);
  });
});

let placeA: any;
describe("2-5. places, duplicates, tags", () => {
  it("adds a location manually with category + multiple tags", async () => {
    const r = await c.post("/api/places", { name: "Hidden Noodle Shop", lat: 13.7563, lng: 100.5018, address: "12 Yaowarat Rd, Bangkok", categoryName: "Food", tags: ["Cheap", "Hidden Gem", "Local Favourite"], countryCode: "TH", city: "Bangkok", notes: "Try the boat noodles" });
    expect(r.status).toBe(201); placeA = r.json.place;
    expect(placeA.tags.sort()).toEqual(["Cheap", "Hidden Gem", "Local Favourite"]);
    expect(placeA.category.name).toBe("Food"); expect(placeA.statuses).toEqual(["WANT_TO_VISIT"]);
  });
  it("saves a Google Places result (snapshot fields) keyed by Google Place ID", async () => {
    // exercises the same endpoint the UI calls after a Places search, using a Google-shaped payload
    const r = await c.post("/api/places", { name: "Gardens by the Bay", lat: 1.2816, lng: 103.8636, googlePlaceId: "ChIJMTest123456789", gRating: 4.7, gReviewCount: 90000, gPriceLevel: 2, gTypes: ["tourist_attraction", "park"], countryCode: "SG", city: "Singapore", timezone: "Asia/Singapore" });
    expect(r.status).toBe(201); expect(r.json.place.origin).toBe("GOOGLE"); expect(r.json.place.googlePlaceId).toBe("ChIJMTest123456789"); expect(r.json.place.category.name).toBe("Nature");
  });
  it("detects duplicates by Google ID, proximity, name, address; offers merge", async () => {
    let r = await c.post("/api/places", { name: "Totally Different", lat: 50, lng: 10, googlePlaceId: "ChIJMTest123456789" });
    expect(r.status).toBe(409); expect(r.json.duplicates[0].reasons).toContain("Same Google Place ID");
    r = await c.post("/api/places", { name: "hidden noodle shop ", lat: 13.7563, lng: 100.5019 });
    expect(r.status).toBe(409); expect(r.json.duplicates[0].id).toBe(placeA.id);
    r = await c.post("/api/places", { name: "Other name", lat: 13.9, lng: 100.9, address: "12 Yaowarat Road, Bangkok" });
    expect(r.status).toBe(409); expect(r.json.duplicates[0].reasons).toContain("Same address");
    const chk = await c.post("/api/places/check", { name: "Hidden Noodle Shop", lat: 13.8, lng: 100.55 });
    expect(chk.json.duplicates[0].reasons).toContain("Same name");
    const merged = await c.post("/api/places", { name: "Hidden Noodle Shop", lat: 13.7563, lng: 100.5018, mergeIntoId: placeA.id, tags: ["Scenic"], statuses: ["FAVOURITE"] });
    expect(merged.status).toBe(200); expect(merged.json.merged).toBe(true); expect(merged.json.place.tags).toContain("Scenic"); expect(merged.json.place.statuses).toContain("FAVOURITE");
    const forced = await c.post("/api/places", { name: "Hidden Noodle Shop", lat: 13.7563, lng: 100.5018, force: true });
    expect(forced.status).toBe(201); await c.del(`/api/places/${forced.json.place.id}`);
  });
  it("merges two existing places, moving visits", async () => {
    const a = (await c.post("/api/places", { name: "Merge Target", lat: 10, lng: 10, force: true })).json.place;
    const b = (await c.post("/api/places", { name: "Merge Source", lat: 20, lng: 20, force: true, tags: ["Cheap"] })).json.place;
    await c.post(`/api/places/${b.id}/visits`, { visitedAt: "2026-01-01" });
    const m = await c.post(`/api/places/${a.id}/merge`, { sourceId: b.id });
    expect(m.status).toBe(200); expect(m.json.tags).toContain("Cheap"); expect(m.json.visitCount).toBe(1);
    expect((await c.get(`/api/places/${b.id}`)).status).toBe(404);
  });
  it("filters by tag, status, category, text and paginates", async () => {
    expect((await c.get("/api/places?tag=Cheap,Hidden%20Gem")).json.items.map((p: any) => p.id)).toContain(placeA.id);
    expect((await c.get("/api/places?q=boat%20noodles")).json.total).toBeGreaterThanOrEqual(1);
    expect((await c.get("/api/places?status=VISITED&category=Food")).json.items.find((p: any) => p.id === placeA.id)).toBeUndefined();
    expect((await c.get("/api/places?pageSize=1")).json.items).toHaveLength(1);
    expect((await c.get("/api/places?lat=13.7563&lng=100.5018&radiusKm=1")).json.items[0].distanceM).toBeLessThan(1000);
  });
  it("PostGIS geography column is populated and indexed", async () => {
    const { db } = await import("@/lib/db");
    const [r] = await db.$queryRaw<{ wkt: string }[]>`SELECT ST_AsText(geog::geometry) AS wkt FROM "Place" WHERE id = ${placeA.id}`;
    expect(r.wkt).toBe("POINT(100.5018 13.7563)");
  });
  it("validates input and isolates users", async () => {
    expect((await c.post("/api/places", { name: "", lat: 200, lng: 0 })).status).toBe(400);
    const other = await newUser("iso");
    expect((await other.c.get(`/api/places/${placeA.id}`)).status).toBe(404);
    expect((await other.c.patch(`/api/places/${placeA.id}`, { name: "hax" })).status).toBe(404);
    expect((await other.c.del(`/api/places/${placeA.id}`)).status).toBe(404);
  });
});

describe("6-8. collections, visits", () => {
  it("creates collections and manages places (a place can be in many)", async () => {
    const c1 = (await c.post("/api/collections", { name: "Singapore Food Bucket List", description: "eats" })).json;
    const c2 = (await c.post("/api/collections", { name: "Places to Revisit" })).json;
    for (const col of [c1, c2]) expect((await c.post(`/api/collections/${col.id}/places`, { placeIds: [placeA.id] })).json.added).toBe(1);
    expect((await c.get(`/api/collections/${c1.id}`)).json.places).toHaveLength(1);
    expect((await c.get(`/api/places/${placeA.id}`)).json.collections).toHaveLength(2);
    expect((await c.patch(`/api/collections/${c1.id}`, { name: "Renamed" })).status).toBe(200);
    await c.del(`/api/collections/${c2.id}/places`, { placeIds: [placeA.id] });
    expect((await c.get(`/api/collections/${c2.id}`)).json.places).toHaveLength(0);
    expect((await c.del(`/api/collections/${c2.id}`)).status).toBe(200);
  });
  it("marks visited, records multiple visits, status stays in sync", async () => {
    const v1 = await c.post(`/api/places/${placeA.id}/visits`, { visitedAt: "2026-02-01", rating: 4, experience: "Great", companions: ["Sam"], spend: 5, currency: "THB" });
    const v2 = await c.post(`/api/places/${placeA.id}/visits`, { visitedAt: "2026-06-01", rating: 5, highlights: "second time even better" });
    expect([v1.status, v2.status]).toEqual([201, 201]);
    let p = (await c.get(`/api/places/${placeA.id}`)).json;
    expect(p.visits).toHaveLength(2); expect(p.statuses).toContain("VISITED"); expect(p.statuses).toContain("FAVOURITE"); expect(p.statuses).not.toContain("WANT_TO_VISIT"); expect(p.personalRating).toBe(5);
    await c.del(`/api/visits/${v1.json.id}`); await c.del(`/api/visits/${v2.json.id}`);
    p = (await c.get(`/api/places/${placeA.id}`)).json; expect(p.statuses).not.toContain("VISITED");
  });
});

let trip: any; let tripView: any;
describe("9-14. trips, itinerary, validation, routing", () => {
  let stopIds: string[] = []; let places: any[] = [];
  it("creates a trip with one day per date, in the destination timezone", async () => {
    const r = await c.post("/api/trips", { name: "Japan Test", countryCode: "JP", startDate: "2026-12-20", endDate: "2026-12-23", budget: 100000, currency: "JPY" });
    expect(r.status).toBe(201); trip = r.json;
    tripView = (await c.get(`/api/trips/${trip.id}`)).json;
    expect(tripView.days).toHaveLength(4); expect(tripView.timezone).toBe("Asia/Tokyo"); expect(tripView.status).toBe("PLANNING");
    expect((await c.patch(`/api/trips/${trip.id}`, { status: "UPCOMING" })).json.status).toBe("UPCOMING");
    expect((await c.post("/api/trips", { name: "bad", startDate: "2026-12-20", endDate: "2026-12-19" })).status).toBe(400);
  });
  it("resizes days when dates change, preserving stops", async () => {
    const r = await c.patch(`/api/trips/${trip.id}`, { endDate: "2026-12-24" });
    expect(r.json.days).toHaveLength(5);
    const r2 = await c.patch(`/api/trips/${trip.id}`, { endDate: "2026-12-23" });
    expect(r2.json.days).toHaveLength(4);
  });
  it("adds stops, computes legs/arrival times, supports meal breaks", async () => {
    const mk = async (name: string, lat: number, lng: number, hours?: any) => (await c.post("/api/places", { name, lat, lng, force: true, countryCode: "JP", city: "Tokyo", gOpeningHours: hours, visitMinutes: 60 })).json.place;
    const weekdayMuseum = [1, 2, 3, 4, 5].map((d) => ({ open: { day: d, hour: 10 }, close: { day: d, hour: 17 } }));
    places = [await mk("Senso-ji", 35.7148, 139.7967), await mk("Skytree", 35.7101, 139.8107), await mk("Meiji Jingu", 35.6764, 139.6993), await mk("Closed Museum", 35.69, 139.75, weekdayMuseum)];
    const day = tripView.days[0];
    for (const p of places.slice(0, 3)) {
      const r = await c.post(`/api/trips/${trip.id}/days/${day.id}/stops`, { placeId: p.id });
      expect(r.status).toBe(201);
    }
    const meal = await c.post(`/api/trips/${trip.id}/days/${day.id}/stops`, { kind: "MEAL", durationMin: 45 });
    const d = meal.json.day;
    expect(d.stops).toHaveLength(4); stopIds = d.stops.map((s: any) => s.id);
    expect(d.stops[1].legMin).toBeGreaterThan(0); expect(d.stops[1].arriveMin).toBeGreaterThanOrEqual(d.stops[0].departMin + d.stops[1].legMin);
    expect(d.stops[1].legSource).toMatch(/haversine-estimate|google-routes/);
    expect(d.summary.stops).toBe(4);
    const p0 = (await c.get(`/api/places/${places[0].id}`)).json; expect(p0.statuses).toContain("PLANNED");
  });
  it("rearranges stops and recomputes the schedule (drag-and-drop endpoint)", async () => {
    const day = tripView.days[0];
    const reversed = [...stopIds].reverse();
    const r = await c.post(`/api/trips/${trip.id}/days/${day.id}/reorder`, { stopIds: reversed });
    expect(r.json.stops.map((s: any) => s.id)).toEqual(reversed);
    expect(r.json.stops[0].legMin).toBe(0);
    expect((await c.post(`/api/trips/${trip.id}/days/${day.id}/reorder`, { stopIds: [reversed[0]] })).status).toBe(400);
    await c.post(`/api/trips/${trip.id}/days/${day.id}/reorder`, { stopIds });
  });
  it("detects conflicts: pinned overlap, outside hours; allows override", async () => {
    const day = tripView.days[1];
    await c.post(`/api/trips/${trip.id}/days/${day.id}/stops`, { placeId: places[0].id, arriveMin: 600, durationMin: 120 });
    const b = await c.post(`/api/trips/${trip.id}/days/${day.id}/stops`, { placeId: places[2].id, arriveMin: 660 });
    const d = b.json.day;
    expect(d.issues.some((i: any) => i.code === "OVERLAP" && i.severity === "critical")).toBe(true);
    expect(d.counts.critical).toBeGreaterThan(0);
    // 2026-12-21 is a Monday: museum opens 10:00, so 08:00 is outside hours
    const m = await c.post(`/api/trips/${trip.id}/days/${day.id}/stops`, { placeId: places[3].id, arriveMin: 8 * 60, durationMin: 60 });
    expect(m.json.day.issues.some((i: any) => i.code === "OUTSIDE_HOURS" && i.severity === "warning")).toBe(true);
    const museumStop = m.json.day.stops.find((s: any) => s.place?.id === places[3].id);
    const ack = await c.patch(`/api/stops/${museumStop.id}`, { acknowledge: { code: "OUTSIDE_HOURS", on: true } });
    expect(ack.json.issues.find((i: any) => i.code === "OUTSIDE_HOURS").overridden).toBe(true);
    expect(ack.json.counts.warning).toBeLessThan(m.json.day.counts.warning);
  });
  it("editing an arrival time pins the stop; pinned stops never move on optimise", async () => {
    const d0 = (await c.get(`/api/trips/${trip.id}/days/${tripView.days[0].id}`)).json;
    const s = d0.stops[2];
    const r = await c.patch(`/api/stops/${s.id}`, { arriveMin: 15 * 60 });
    expect(r.json.stops.find((x: any) => x.id === s.id)).toMatchObject({ arriveMin: 900, confirmed: true });
    const prop = (await c.post(`/api/trips/${trip.id}/days/${tripView.days[0].id}/optimise`)).json;
    expect(prop.pinned).toContain(s.id);
    expect(prop.after).toBeDefined(); expect(Array.isArray(prop.changes)).toBe(true);
    const applied = await c.put(`/api/trips/${trip.id}/days/${tripView.days[0].id}/optimise`, { order: prop.order });
    expect(applied.json.stops.find((x: any) => x.id === s.id).arriveMin).toBe(900);
  });
  it("optimise only proposes: nothing changes until applied", async () => {
    const before = (await c.get(`/api/trips/${trip.id}/days/${tripView.days[0].id}`)).json.stops.map((s: any) => s.id);
    await c.post(`/api/trips/${trip.id}/days/${tripView.days[0].id}/optimise`);
    const after = (await c.get(`/api/trips/${trip.id}/days/${tripView.days[0].id}`)).json.stops.map((s: any) => s.id);
    expect(after).toEqual(before);
  });
  it("calculates routes for all modes (estimate fallback labelled when Google key absent)", async () => {
    const r = await c.post("/api/routes", { from: { lat: 35.7148, lng: 139.7967 }, to: { lat: 35.6764, lng: 139.6993 } });
    expect(r.status).toBe(200); expect(r.json.results).toHaveLength(4);
    for (const x of r.json.results) { expect(x.minutes).toBeGreaterThan(0); expect(["google-routes", "haversine-estimate"]).toContain(x.source); }
    const walk = r.json.results.find((x: any) => x.mode === "WALK").minutes, drive = r.json.results.find((x: any) => x.mode === "DRIVE").minutes;
    expect(walk).toBeGreaterThan(drive);
  });
  it("changing travel mode recomputes the leg; manual override is kept", async () => {
    const d = (await c.get(`/api/trips/${trip.id}/days/${tripView.days[0].id}`)).json;
    const s = d.stops[1]; const walkMin = s.legMin;
    const r = await c.patch(`/api/stops/${s.id}`, { travelMode: "DRIVE" });
    expect(r.json.stops.find((x: any) => x.id === s.id).legMin).toBeLessThanOrEqual(walkMin);
    const r2 = await c.patch(`/api/stops/${s.id}`, { travelMin: 77 });
    expect(r2.json.stops.find((x: any) => x.id === s.id)).toMatchObject({ legMin: 77, legSource: "manual" });
  });
  it("removes stops", async () => {
    const d = (await c.get(`/api/trips/${trip.id}/days/${tripView.days[0].id}`)).json;
    const del = await c.del(`/api/stops/${d.stops[0].id}`);
    expect(del.json.stops).toHaveLength(d.stops.length - 1); expect(del.json.stops[0].legMin).toBe(0);
  });
  it("trip prep: flights, accommodation, packing checklist", async () => {
    expect((await c.post(`/api/trips/${trip.id}/prep/flights`, { origin: "SIN", destination: "HND", number: "SQ12", reference: "ABC123" })).status).toBe(201);
    expect((await c.post(`/api/trips/${trip.id}/prep/accommodations`, { name: "Hotel", checkIn: "2026-12-20T15:00:00Z", url: "https://example.com" })).status).toBe(201);
    const item = (await c.post(`/api/trips/${trip.id}/prep/packing`, { label: "Passport", kind: "DOCUMENT" })).json;
    expect((await c.patch(`/api/prep/packing/${item.id}`, { done: true })).json.done).toBe(true);
    expect((await c.get(`/api/trips/${trip.id}/prep/packing`)).json).toHaveLength(1);
    expect((await c.post(`/api/trips/${trip.id}/prep/flights`, { origin: "" })).status).toBe(400);
    expect((await c.get(`/api/trips/${trip.id}`)).json.flights).toHaveLength(1);
  });
});

describe("17. expenses", () => {
  it("records multi-currency expenses with preserved historical rates, summaries, CSV", async () => {
    const t = (await c.get("/api/trips")).json[0];
    const e1 = await c.post("/api/expenses", { tripId: t.id, category: "FOOD", description: "Ramen", amount: 1500, currency: "JPY", spentOn: "2026-12-20", fxRate: 0.0089 });
    expect(e1.status).toBe(201); expect(e1.json.amountHome).toBeCloseTo(13.35, 2); expect(e1.json.homeCurrency).toBe("SGD");
    const e2 = await c.post("/api/expenses", { tripId: t.id, category: "TRANSPORT", description: "Metro", amount: 500, currency: "JPY", spentOn: "2026-12-20" });
    expect(e2.json.fxRate).toBeCloseTo(0.0089, 6); // reused stored rate
    await c.post("/api/fx", { base: "JPY", quote: "SGD", rate: 0.01 });
    const e3 = await c.post("/api/expenses", { category: "SHOPPING", description: "Souvenir", amount: 1000, currency: "JPY", spentOn: "2026-12-21" });
    expect(e3.json.fxRate).toBeCloseTo(0.01, 6);
    const old = (await c.get(`/api/expenses?tripId=${t.id}`)).json.find((x: any) => x.id === e1.json.id);
    expect(old.fxRate).toBeCloseTo(0.0089, 6); // history not overwritten
    const sgd = await c.post("/api/expenses", { tripId: t.id, category: "ACCOMMODATION", description: "Hotel", amount: 100, currency: "SGD", spentOn: "2026-12-21" });
    expect(sgd.json.fxRate).toBe(1);
    const noRate = await c.post("/api/expenses", { category: "OTHER", description: "x", amount: 5, currency: "ZZZ", spentOn: "2026-12-21", fxRate: undefined });
    expect([200, 201, 422]).toContain(noRate.status);
    const sum = (await c.get(`/api/expenses/summary?tripId=${t.id}`)).json;
    expect(sum.total).toBeCloseTo(13.35 + 4.45 + 100, 1); expect(sum.byCategory[0].category).toBe("ACCOMMODATION"); expect(sum.byDay.length).toBe(2);
    const csv = await c.get("/api/expenses/export"); expect(csv.text.split("\n")[0]).toContain("fx_rate_to_home"); expect(csv.text).toContain("Ramen");
    expect((await c.patch(`/api/expenses/${e2.json.id}`, { description: "Metro ticket" })).json.fxRate).toBeCloseTo(0.0089, 6);
    expect((await c.del(`/api/expenses/${e2.json.id}`)).status).toBe(200);
  });
  it("links an expense to an itinerary stop and rejects foreign stops", async () => {
    const t = (await c.get("/api/trips")).json[0]; const full = (await c.get(`/api/trips/${t.id}`)).json;
    const stop = full.days.flatMap((d: any) => d.stops)[0];
    const e = await c.post("/api/expenses", { tripId: t.id, stopId: stop.id, category: "ATTRACTION", description: "Ticket", amount: 10, currency: "SGD", spentOn: "2026-12-20" });
    expect(e.status).toBe(201);
    const other = await newUser("exp");
    expect((await other.c.post("/api/expenses", { stopId: stop.id, category: "FOOD", description: "x", amount: 1, currency: "SGD", spentOn: "2026-12-20" })).status).toBe(404);
  });
});

describe("18. statistics + journal + map", () => {
  it("statistics reflect real data and don't fabricate distance", async () => {
    const u2 = await newUser("stats");
    const k = u2.c;
    let s = (await k.get("/api/stats")).json;
    expect(s).toMatchObject({ countriesVisited: 0, placesVisited: 0, totalTrips: 0, totalDistanceKm: null });
    const th = (await k.post("/api/places", { name: "Wat Pho", lat: 13.746, lng: 100.4927, countryCode: "TH", city: "Bangkok", categoryName: "Historical Site" })).json.place;
    const jp = (await k.post("/api/places", { name: "Kiyomizu", lat: 34.9949, lng: 135.785, countryCode: "JP", city: "Kyoto", categoryName: "Historical Site" })).json.place;
    await k.post(`/api/places/${th.id}/visits`, { visitedAt: "2025-01-01" }); await k.post(`/api/places/${th.id}/visits`, { visitedAt: "2025-02-01" });
    s = (await k.get("/api/stats")).json;
    expect(s.countriesVisited).toBe(1); expect(s.citiesVisited).toBe(1); expect(s.placesVisited).toBe(1); expect(s.totalVisits).toBe(2);
    expect(s.mostVisitedCountries[0]).toEqual({ name: "Thailand", count: 2 }); expect(s.mostVisitedCategories[0].name).toBe("Historical Site");
    await k.post(`/api/places/${jp.id}/visits`, { visitedAt: "2025-03-01" });
    await k.post("/api/trips", { name: "Past", countryCode: "TH", startDate: "2025-01-01", endDate: "2025-01-05", status: "COMPLETED" });
    s = (await k.get("/api/stats")).json;
    expect(s.countriesVisited).toBe(2); expect(s.totalTravelDays).toBe(5); expect(s.totalTrips).toBe(1); expect(s.completedTrips).toBe(1);
    const map = (await k.get("/api/map")).json; expect(map.places).toHaveLength(2);
    const cp = (await k.get("/api/map/country?code=TH")).json; expect(cp.visited).toBe(true); expect(cp.placesVisited).toHaveLength(1);
  });
  it("journal entries: create, search, export", async () => {
    const e = await c.post("/api/journal", { title: "Bangkok nights", body: "Boat noodles forever", entryDate: "2026-02-02", tags: ["food"], countryCode: "TH" });
    expect(e.status).toBe(201);
    const s = (await c.get("/api/journal?q=noodles")).json; expect(s.entries.length).toBe(1);
    expect((await c.patch(`/api/journal/${e.json.id}`, { body: "edited" })).status).toBe(200);
    const md = await c.get("/api/journal/export"); expect(md.text).toContain("Bangkok nights");
  });
});

describe("uploads + files", () => {
  it("accepts real images, re-encodes to webp, serves only to the owner, rejects non-images", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#c33" } }).png().toBuffer();
    const fd = new FormData(); fd.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "x.png"); fd.append("attach", `place:${placeA.id}`);
    const r = await c.req("POST", "/api/uploads", fd);
    expect(r.status).toBe(200);
    const got = await fetch(BASE + r.json.url, { headers: { Cookie: c.cookie } }); expect(got.status).toBe(200); expect(got.headers.get("content-type")).toBe("image/webp");
    expect((await fetch(BASE + r.json.url)).status).toBe(404);
    const bad = new FormData(); bad.append("file", new Blob(["<script>alert(1)</script>"], { type: "image/png" }), "x.png");
    expect((await c.req("POST", "/api/uploads", bad)).status).toBe(415);
    expect((await c.get(`/api/places/${placeA.id}`)).json.photos).toHaveLength(1);
  });
});

describe("import/export + demo + account", () => {
  it("imports Google Takeout GeoJSON + CSV, reports duplicates and unresolved", async () => {
    const geo = JSON.stringify({ type: "FeatureCollection", features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [139.7454, 35.6586] }, properties: { Title: "Tokyo Tower", Location: { Address: "4 Chome-2-8 Shibakoen", "Country Code": "JP" }, google_maps_url: "http://maps.google.com/?cid=1" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] }, properties: { Title: "Unresolvable thing" } },
    ] });
    let r = (await c.post("/api/places/import", { content: geo, filename: "Saved Places.json", tag: "takeout" })).json;
    expect(r.imported).toBe(1); expect(r.unresolved).toHaveLength(1);
    r = (await c.post("/api/places/import", { content: geo, filename: "Saved Places.json" })).json;
    expect(r.imported).toBe(0); expect(r.duplicates).toHaveLength(1);
    const csv = 'Title,Note,URL,Tags,Comment\n"Shibuya Sky","great, views","https://www.google.com/maps/place/Shibuya+Sky/@35.6585,139.7022,17z/data=!3d35.6585!4d139.7022",rooftop;view,\n';
    r = (await c.post("/api/places/import", { content: csv, filename: "x.csv" })).json; expect(r.imported).toBe(1);
    const found = (await c.get("/api/places?q=Shibuya")).json.items[0]; expect(found.tags).toContain("rooftop");
    const exp = await c.get("/api/places/export"); expect(exp.text).toContain("Tokyo Tower");
  });
  it("parses pasted Google Maps URLs (coordinates, no Google key needed)", async () => {
    const r = await c.post("/api/places/from-url", { url: "https://www.google.com/maps/place/Senso-ji/@35.7148,139.7967,17z/data=!3d35.7147651!4d139.7966553" });
    expect(r.status).toBe(200); expect(r.json.draft.name).toBe("Senso-ji"); expect(r.json.draft.lat).toBeCloseTo(35.7147651);
    expect((await c.post("/api/places/from-url", { url: "https://evil.example/x" })).status).toBe(400);
  });
  it("sample data loads separately, is excluded from stats by default, and is fully removable", async () => {
    const d = await newUser("demo");
    expect((await d.c.get("/api/stats")).json.placesVisited).toBe(0);
    expect((await d.c.post("/api/settings/demo", { action: "load" })).json.loaded).toBe(true);
    const places = (await d.c.get("/api/places?pageSize=200")).json;
    expect(places.items.length).toBeGreaterThan(20); expect(places.items.every((p: any) => p.origin === "DEMO")).toBe(true);
    for (const cc of ["SG", "JP", "AU", "IN"]) expect(places.items.some((p: any) => p.countryCode === cc)).toBe(true);
    expect((await d.c.get("/api/stats")).json.placesVisited).toBe(0);
    const withDemo = (await d.c.get("/api/stats?includeDemo=1")).json; expect(withDemo.placesVisited).toBeGreaterThan(3); expect(withDemo.countriesVisited).toBe(1);
    const trips = (await d.c.get("/api/trips")).json; expect(trips.length).toBe(3); expect(trips.every((t: any) => t.isDemo)).toBe(true);
    const jp = trips.find((t: any) => t.name.includes("Japan")); expect(jp.stops).toBeGreaterThan(3);
    await d.c.post("/api/places", { name: "My real place", lat: 1, lng: 1 });
    await d.c.post("/api/settings/demo", { action: "remove" });
    expect((await d.c.get("/api/places?pageSize=200")).json.items.map((p: any) => p.name)).toEqual(["My real place"]);
    expect((await d.c.get("/api/trips")).json).toHaveLength(0);
    expect((await d.c.get("/api/expenses")).json).toHaveLength(0);
  });
  it("exports all account data and deletes the account permanently", async () => {
    const d = await newUser("del");
    await d.c.post("/api/places", { name: "Bye", lat: 3, lng: 3 });
    const exp = (await d.c.get("/api/settings/export")).json; expect(exp.places).toHaveLength(1); expect(JSON.stringify(exp)).not.toContain("passwordHash");
    expect((await d.c.del("/api/settings/account", { password: "wrong-password!", confirm: "DELETE" })).status).toBe(403);
    expect((await d.c.del("/api/settings/account", { password: d.password, confirm: "DELETE" })).status).toBe(200);
    const { db } = await import("@/lib/db");
    expect(await db.user.count({ where: { id: d.id } })).toBe(0); expect(await db.place.count({ where: { userId: d.id } })).toBe(0);
    expect((await d.c.get("/api/places")).status).toBe(401);
  });
  it("settings: ranking weights validated and persisted; health endpoint", async () => {
    expect((await c.patch("/api/settings", { weights: { rating: 0, volume: 0, personal: 0, distance: 0, value: 0, seasonal: 0, opening: 0 } })).status).toBe(400);
    expect((await c.patch("/api/settings", { weights: { rating: 40, volume: 10, personal: 10, distance: 20, value: 10, seasonal: 5, opening: 5 }, dayStart: "07:00" })).status).toBe(200);
    expect((await c.get("/api/settings")).json.weights.rating).toBe(40);
    expect((await fetch(BASE + "/api/health")).status).toBe(200);
  });
  it("discovery degrades gracefully without Google: still returns saved places", async () => {
    const r = await c.get("/api/discover?lat=13.7563&lng=100.5018&radiusKm=3&categories=restaurants&saved=1");
    expect(r.status).toBe(200);
    if (!process.env.GOOGLE_MAPS_SERVER_KEY) { expect(r.json.error.code).toBe("not_configured"); expect(r.json.items).toEqual([]); }
    expect(r.json.saved.length).toBeGreaterThan(0); expect(r.json.saved[0].distanceM).toBeDefined();
  });
});

describe("Google usage guard API (no Google calls are made)", () => {
  it("exposes counters, clamps limits server-side, and the master switch gates config", async () => {
    const u = (await c.get("/api/google/usage")).json;
    expect(u.buckets.map((b: any) => b.id)).toEqual(expect.arrayContaining(["places_search", "places_details", "routes", "matrix_elements", "geocode", "maps_loads"]));
    for (const b of u.buckets) { expect(b.monthly).toBeLessThanOrEqual(b.maxMonthly); expect(b.maxMonthly).toBeLessThanOrEqual(Math.floor(b.freeCap * 0.9)); }
    const raised = (await c.patch("/api/google/usage", { limits: { places_search: { monthly: 50000 } } })).json;
    expect(raised.buckets.find((b: any) => b.id === "places_search").monthly).toBe(900); // cannot exceed 90% of the free tier
    const lowered = (await c.patch("/api/google/usage", { limits: { places_search: { monthly: 5, daily: 2 } } })).json;
    expect(lowered.buckets.find((b: any) => b.id === "places_search")).toMatchObject({ monthly: 5, daily: 2 });
    expect((await c.patch("/api/google/usage", { limits: { bogus: { monthly: 1 } } })).status).toBe(400);
    await c.patch("/api/google/usage", { enabled: false });
    expect((await c.get("/api/config")).json).toMatchObject({ googleEnabled: false, mapsKey: null });
    expect((await c.post("/api/google/maps-load")).status).toBe(429); // map loads are refused while paused
    await c.patch("/api/google/usage", { enabled: true, limits: { places_search: { monthly: 600, daily: 120 } } });
    expect((await c.post("/api/google/maps-load")).status).toBe(200);
  });
});
