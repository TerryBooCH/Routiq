import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseOsmOpeningHours } from "@/lib/opening-hours";
import { checkHours, openNow } from "@/lib/hours";
import { GeoError, computeRoute, geocode, nearbySearch, osmTypes, overpassQuery, placeDetails, routeMatrix, textSearch } from "@/lib/osm";
import { categoryFromGoogleTypes } from "@/server/taxonomy";
import { rankPlace } from "@/lib/ranking";

// SAFETY: fetch is stubbed in every test — nothing here ever reaches the public OpenStreetMap servers.
const realFetch = globalThis.fetch; const fake = vi.fn();
beforeEach(() => { fake.mockReset(); vi.stubGlobal("fetch", fake); delete process.env.GEO_DISABLED; });
afterAll(() => { vi.unstubAllGlobals(); globalThis.fetch = realFetch; });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

describe("OSM opening_hours parser", () => {
  it("parses 24/7, weekday ranges, multiple ranges, off days", () => {
    expect(parseOsmOpeningHours("24/7")).toEqual([{ open: { day: 0, hour: 0 } }]);
    const p = parseOsmOpeningHours("Mo-Fr 09:00-12:00,13:00-17:30; Sa 10:00-14:00; Su off")!;
    expect(checkHours(p, 2, 10 * 60, 11 * 60)).toMatchObject({ known: true, open: true });
    expect(checkHours(p, 2, 12 * 60 + 15, 12 * 60 + 45)).toMatchObject({ open: false }); // lunch gap
    expect(checkHours(p, 6, 11 * 60, 12 * 60)).toMatchObject({ open: true });
    expect(checkHours(p, 0, 11 * 60, 12 * 60)).toMatchObject({ open: false, fullyClosedThatDay: true });
  });
  it("handles overnight ranges and 24:00", () => {
    const bar = parseOsmOpeningHours("Fr,Sa 20:00-02:00")!;
    expect(openNow(bar, 6, 60)).toBe(true); expect(openNow(bar, 5, 21 * 60)).toBe(true); expect(openNow(bar, 6, 4 * 60)).toBe(false);
    expect(openNow(parseOsmOpeningHours("Mo-Su 00:00-24:00"), 3, 23 * 60 + 30)).toBe(true);
  });
  it("returns null (unknown) for anything it can't be sure about — never guesses", () => {
    for (const bad of ["sunrise-sunset", "Mo-Fr 09:00-17:00; Jan-Mar off", "Mo-Fr 09:00+", "by appointment", "", "week 1-10 Mo 09:00-10:00"]) expect(parseOsmOpeningHours(bad)).toBeNull();
    expect(parseOsmOpeningHours(null)).toBeNull();
  });
  it("ignores public-holiday rules rather than failing", () => {
    expect(parseOsmOpeningHours("Mo-Fr 09:00-17:00; PH off")).toHaveLength(5);
  });
});

describe("OSM tag mapping", () => {
  it("maps tags into the category vocabulary used across Routiq", () => {
    expect(categoryFromGoogleTypes(osmTypes({ amenity: "restaurant" }))).toBe("Food");
    expect(categoryFromGoogleTypes(osmTypes({ tourism: "hotel" }))).toBe("Accommodation");
    expect(categoryFromGoogleTypes(osmTypes({ leisure: "park" }))).toBe("Nature");
    expect(categoryFromGoogleTypes(osmTypes({ tourism: "museum" }))).toBe("Historical Site");
    expect(categoryFromGoogleTypes(osmTypes({ tourism: "attraction" }))).toBe("Attraction");
    expect(categoryFromGoogleTypes(osmTypes({ shop: "mall" }))).toBe("Shopping");
  });
});

describe("Overpass nearby search", () => {
  it("builds one query for all categories, AND-clauses and alternatives", () => {
    const q = overpassQuery({ lat: 1.3, lng: 103.8 }, 2000, ["restaurants", "fine_dining", "parks"], 60);
    expect(q).toContain('nwr["amenity"="restaurant"]["name"](around:2000,1.30000,103.80000);');
    expect(q).toContain('["amenity"="restaurant"]["stars"]'); expect(q).toContain('["leisure"~"^(park|garden|nature_reserve)$"]'); expect(q).toContain("out center tags 60;");
  });
  it("parses elements, drops unnamed ones, dedupes, sorts well-known first, never invents ratings", async () => {
    fake.mockResolvedValueOnce(json({ elements: [
      { type: "node", id: 1, lat: 1.3, lon: 103.8, tags: { name: "Quiet Cafe", amenity: "cafe" } },
      { type: "way", id: 2, center: { lat: 1.31, lon: 103.81 }, tags: { name: "Big Museum", tourism: "museum", wikidata: "Q1", opening_hours: "Mo-Su 10:00-18:00" } },
      { type: "node", id: 3, lat: 1.32, lon: 103.82, tags: { amenity: "bench" } },
      { type: "node", id: 1, lat: 1.3, lon: 103.8, tags: { name: "Quiet Cafe", amenity: "cafe" } },
    ] }));
    const r = await nearbySearch({ lat: 1.3, lng: 103.8 }, 3000, ["museums", "cafes"]);
    expect(r.map((x) => x.name)).toEqual(["Big Museum", "Quiet Cafe"]);
    expect(r[0]).toMatchObject({ googlePlaceId: "osm:way/2", notable: true, timezone: "Asia/Singapore" });
    expect(r[0].hours).toHaveLength(7); expect(r[0].rating).toBeUndefined(); expect(r[0].reviewCount).toBeUndefined(); expect(r[0].priceLevel).toBeUndefined();
    expect(fake).toHaveBeenCalledTimes(1);
    const [url, init] = fake.mock.calls[0] as [string, RequestInit]; expect(url).toContain("overpass"); expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^Routiq\//);
  });
  it("identical repeat lookups are cached (no second request)", async () => {
    fake.mockResolvedValue(json({ elements: [{ type: "node", id: 9, lat: 5, lon: 5, tags: { name: "X", amenity: "cafe" } }] }));
    await nearbySearch({ lat: 5, lng: 5 }, 1000, ["cafes"]); await nearbySearch({ lat: 5, lng: 5 }, 1000, ["cafes"]);
    expect(fake).toHaveBeenCalledTimes(1);
  });
  it("falls back to the second Overpass mirror, and reports a friendly error when the service is busy", async () => {
    fake.mockResolvedValueOnce(new Response("busy", { status: 429 })).mockResolvedValueOnce(new Response("busy", { status: 429 })).mockResolvedValueOnce(new Response("busy", { status: 429 }));
    fake.mockResolvedValueOnce(json({ elements: [{ type: "node", id: 77, lat: 6, lon: 6, tags: { name: "Mirror", amenity: "bar" } }] }));
    const r = await nearbySearch({ lat: 6, lng: 6 }, 1000, ["bars"]);
    expect(r[0].name).toBe("Mirror");
    expect(String(fake.mock.calls.at(-1)![0])).toContain("kumi");
  }, 30_000);
});

describe("Nominatim search, details, geocoding", () => {
  const hit = { osm_type: "node", osm_id: 42, lat: "35.7148", lon: "139.7967", name: "Senso-ji", display_name: "Senso-ji, Asakusa, Tokyo, Japan", category: "amenity", type: "place_of_worship", address: { country: "Japan", country_code: "jp", city: "Taito" }, extratags: { opening_hours: "Mo-Su 06:00-17:00", wikidata: "Q1", website: "https://www.senso-ji.jp" } };
  it("maps a search result, including country, timezone and hours", async () => {
    fake.mockResolvedValueOnce(json([hit]));
    const [p] = await textSearch("senso-ji", { center: { lat: 35.7, lng: 139.8 } });
    expect(p).toMatchObject({ googlePlaceId: "osm:node/42", name: "Senso-ji", countryCode: "JP", country: "Japan", timezone: "Asia/Tokyo", notable: true, website: "https://www.senso-ji.jp" });
    expect(p.types).toContain("place_of_worship"); expect(p.hours).toHaveLength(7);
    expect(String(fake.mock.calls[0][0])).toContain("nominatim"); expect(String(fake.mock.calls[0][0])).toContain("viewbox=");
  });
  it("placeDetails validates ids and looks up by OSM id", async () => {
    await expect(placeDetails("ChIJ../etc")).rejects.toMatchObject({ code: "bad_request" });
    fake.mockResolvedValueOnce(json([hit]));
    expect((await placeDetails("osm:node/42")).name).toBe("Senso-ji");
    expect(String(fake.mock.calls[0][0])).toContain("osm_ids=N42");
  });
  it("geocode returns coordinates + country; no match → null", async () => {
    fake.mockResolvedValueOnce(json([hit])); expect(await geocode("Tokyo")).toMatchObject({ lat: 35.7148, lng: 139.7967, countryCode: "JP" });
    fake.mockResolvedValueOnce(json([])); expect(await geocode("zzzzqqqq")).toBeNull();
  });
});

describe("OSRM routing", () => {
  it("walk/cycle/drive use the matching profile; geometry and units are mapped", async () => {
    fake.mockResolvedValueOnce(json({ routes: [{ distance: 1234.4, duration: 900.2, geometry: "_p~iF~ps|U_ulLnnqC" }] }));
    const r = await computeRoute({ lat: 1.30, lng: 103.80 }, { lat: 1.31, lng: 103.81 }, "WALK");
    expect(r).toEqual({ meters: 1234, seconds: 900, polyline: "_p~iF~ps|U_ulLnnqC", source: "osm-routing" });
    expect(String(fake.mock.calls[0][0])).toContain("/routed-foot/route/v1/driving/103.800000,1.300000;103.810000,1.310000");
    fake.mockResolvedValueOnce(json({ routes: [{ distance: 1, duration: 1, geometry: "" }] })); await computeRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "BICYCLE");
    expect(String(fake.mock.calls[1][0])).toContain("routed-bike");
  });
  it("public transport is reported as unsupported (callers fall back to a labelled estimate) with no request", async () => {
    await expect(computeRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "TRANSIT")).rejects.toMatchObject({ code: "unsupported" });
    expect(fake).not.toHaveBeenCalled();
  });
  it("matrix maps durations/distances and caps at 10 points", async () => {
    fake.mockResolvedValueOnce(json({ durations: [[0, 60], [70, 0]], distances: [[0, 500], [520, 0]] }));
    const m = await routeMatrix([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }], "DRIVE");
    expect(m[0][1]).toEqual({ meters: 500, seconds: 60, source: "osm-routing" }); expect(m[0][0]).toBeNull();
    await expect(routeMatrix(Array.from({ length: 11 }, () => ({ lat: 1, lng: 1 })), "WALK")).rejects.toBeInstanceOf(GeoError);
  });
});

describe("kill switch and ranking without ratings", () => {
  it("GEO_DISABLED stops every online lookup before any request", async () => {
    process.env.GEO_DISABLED = "true";
    await expect(textSearch("x")).rejects.toMatchObject({ code: "not_configured" });
    await expect(nearbySearch({ lat: 1, lng: 1 }, 100, ["cafes"])).rejects.toBeInstanceOf(GeoError);
    await expect(computeRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "WALK")).rejects.toBeInstanceOf(GeoError);
    expect(fake).not.toHaveBeenCalled();
  });
  it("ranks sensibly with only distance, notability and hours (nothing invented)", () => {
    const origin = { lat: 1.3, lng: 103.8 }; const ctx = { origin, radiusMeters: 5000 };
    const near = rankPlace({ location: origin, notable: true, openNow: true }, ctx);
    const far = rankPlace({ location: { lat: 1.34, lng: 103.8 }, notable: false, openNow: false }, ctx);
    expect(near.score).toBeGreaterThan(far.score);
    expect(near.factors.find((f) => f.key === "rating")!.value).toBeNull(); expect(near.factors.find((f) => f.key === "value")!.value).toBeNull();
    expect(Math.round(near.factors.reduce((s, f) => s + f.contribution, 0) * 10) / 10).toBe(near.score);
  });
});
