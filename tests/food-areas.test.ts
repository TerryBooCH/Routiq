import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: { priceCache: { findMany: async () => [], upsert: async () => {} } } }));

const { buildTrip, textToModel } = await import("@/lib/import");
const { areaCandidates, groupAreas, normPlace } = await import("@/components/trip/places");
const { pickArea } = await import("@/server/areas");
type Hit = import("@/server/geo").NominatimHit;
const { isHotelStop, mapsDayRoute, newActivity, newDay, newItem, newTravel } = await import("@/lib/itinerary");

const NOW = new Date("2026-12-01T10:00:00+08:00");
const japan = () => {
  const r = buildTrip(textToModel(readFileSync(new URL("./fixtures/japan.txt", import.meta.url), "utf8")), NOW);
  return { title: r.title, startDate: r.startDate, days: r.days, extras: r.extras };
};

// what OpenStreetMap says about the places in that trip
const SHIGA = { region: "Shiga Prefecture", regionKey: "JP-25" }, AICHI = { region: "Aichi Prefecture", regionKey: "JP-23" };
const GIFU = { region: "Gifu Prefecture", regionKey: "JP-21" }, KYOTO = { region: "Kyoto Prefecture", regionKey: "JP-26" }, OSAKA = { region: "Osaka Prefecture", regionKey: "JP-27" };
const town = (t: string, r: { region: string; regionKey: string }) => ({ town: t, ...r, isRegion: false });
const OSM: Record<string, ReturnType<typeof town> | { town: string; region: string; regionKey: string; isRegion: boolean } | null> = {
  osaka: town("Osaka", OSAKA), shiga: { town: "", ...SHIGA, region: "Shiga Prefecture", isRegion: true }, otsu: town("Otsu", SHIGA),
  omihachiman: town("Omihachiman", SHIGA), hikone: town("Hikone", SHIGA), nagoya: town("Nagoya", AICHI), inuyama: town("Inuyama", AICHI),
  takayama: town("Takayama", GIFU), hirayu: town("Takayama", GIFU), shirakawago: town("Shirakawa", GIFU), gifu: town("Gifu", GIFU),
  kyoto: town("Kyoto", KYOTO), uji: town("Uji", KYOTO), ski: town("Takayama", GIFU), ropeway: town("Takayama", GIFU),
};
const lookup = (names: string[]) => new Map(names.map((q) => [normPlace(q), OSM[normPlace(q)] ?? null]));

describe("food areas", () => {
  it("finds towns in stop names, not just the day cities", () => {
    const qs = areaCandidates(japan()).map((c) => c.q);
    for (const n of ["Shiga", "Nagoya", "Inuyama", "Gifu", "Kyoto", "Osaka", "Otsu", "Omi-Hachiman", "Hikone", "Uji"]) expect(qs).toContain(n);
    expect(qs.some((q) => /check in|arrive/i.test(q))).toBe(false);
  });

  it("puts towns inside a region on the trip under that region, and keeps other towns apart", () => {
    const cands = areaCandidates(japan());
    const areas = groupAreas(cands, lookup(cands.map((c) => c.q)));
    const byTitle = new Map(areas.map((a) => [a.title, a]));
    const shiga = byTitle.get("Shiga")!;
    expect(shiga.covers).toEqual(expect.arrayContaining(["Otsu", "Omi-Hachiman", "Hikone"]));
    for (const t of ["Otsu", "Omi-Hachiman", "Hikone"]) expect(byTitle.has(t)).toBe(false); // no overlapping lists
    // smaller places get their own list when no region on the trip covers them
    for (const t of ["Inuyama", "Gifu", "Uji", "Nagoya", "Kyoto", "Osaka"]) expect(byTitle.has(t)).toBe(true);
    // "Gifu" and "Gifu city" are one place; a sight ("Ski", "Ropeway") makes no list
    expect(areas.filter((a) => normPlace(a.title) === "gifu")).toHaveLength(1);
    expect(byTitle.has("Ski") || byTitle.has("Ropeway")).toBe(false);
    // every place is in exactly one area
    const all = areas.flatMap((a) => a.names.map(normPlace));
    expect(new Set(all).size).toBe(all.length);
  });

  it("falls back to one area per day city before anything is looked up", () => {
    const cands = areaCandidates(japan());
    const areas = groupAreas(cands, new Map());
    expect(areas.map((a) => a.title)).toContain("Shiga");
    expect(areas.map((a) => a.title)).not.toContain("Otsu"); // stops wait for the lookup
  });

  it("reads OpenStreetMap results: a city beats a region of the same name", () => {
    const hits: Hit[] = [
      { lat: "35.4", lon: "136.8", name: "Gifu Prefecture", addresstype: "province", address: { province: "Gifu Prefecture", "ISO3166-2-lvl4": "JP-21" } },
      { lat: "35.42", lon: "136.76", name: "Gifu", addresstype: "city", address: { city: "Gifu", province: "Gifu Prefecture", "ISO3166-2-lvl4": "JP-21" } },
    ];
    expect(pickArea(hits, "Gifu city")).toMatchObject({ town: "Gifu", regionKey: "JP-21", isRegion: false });
    expect(pickArea([hits[0]], "Gifu")).toMatchObject({ isRegion: true, regionKey: "JP-21" });
    expect(pickArea([{ lat: "34.9", lon: "135.8", name: "Uji", addresstype: "railway", address: { city: "Uji", province: "Kyoto Prefecture", "ISO3166-2-lvl4": "JP-26" } }], "Uji station"))
      .toMatchObject({ town: "Uji", regionKey: "JP-26" });
  });
});

describe("hotel off the map", () => {
  it("knows hotel stops and leaves them out of the day's route", () => {
    expect(isHotelStop("Hotel")).toBe(true);
    expect(isHotelStop("Go to hotel")).toBe(true);
    expect(isHotelStop("Check in Omi-Takashima Station")).toBe(true);
    expect(isHotelStop("Dormy Inn Takayama", "Dormy Inn Takayama")).toBe(true);
    expect(isHotelStop("Hotel Okura Museum")).toBe(true);
    expect(isHotelStop("Nagoya Castle")).toBe(false);
    const d = newDay("Nagoya", "Dormy Inn");
    const a = newActivity("09:00", "Nagoya"); a.items = [{ ...newItem(), text: "Atsuta Jingu" }, { ...newItem(), text: "Nagoya Castle" }];
    d.entries = [a, { ...newTravel("18:00", "Nagoya Castle", "subway"), to: "Hotel" }];
    const url = mapsDayRoute(d)!;
    expect(decodeURIComponent(url)).not.toMatch(/Hotel|Dormy/);
  });
});
