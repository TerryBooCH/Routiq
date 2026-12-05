import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: { priceCache: { findMany: async () => [], upsert: async () => {} } } }));

const { buildTrip, textToModel } = await import("@/lib/import");
const { areaCandidates, foodPlan, groupAreas, normPlace } = await import("@/components/trip/places");
const { foodPrompt } = await import("@/server/food");
const { findPhoto, pickResult } = await import("@/server/food-photos");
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

describe("food plan: big cities first, towns only for what's uniquely theirs", () => {
  it("makes the places you stay the big cities, in trip order", () => {
    const t = japan(); const cands = areaCandidates(t);
    const plan = foodPlan(t.days, cands, lookup(cands.map((c) => c.q)));
    expect(plan.cities.map((c) => c.title)).toEqual(["Shiga", "Nagoya", "Takayama", "Hirayu", "Kyoto", "Osaka"]);
  });
  it("puts each smaller town under the big city in its prefecture", () => {
    const t = japan(); const cands = areaCandidates(t);
    const plan = foodPlan(t.days, cands, lookup(cands.map((c) => c.q)));
    const parent = new Map(plan.towns.map((x) => [x.title, plan.cities.find((c) => c.key === x.parent)?.title]));
    expect(parent.get("Hikone")).toBe("Shiga");
    expect(parent.get("Otsu")).toBe("Shiga");
    expect(parent.get("Inuyama")).toBe("Nagoya");
    expect(parent.get("Uji")).toBe("Kyoto");
    // big cities are never also towns; sights aren't towns; one entry per town
    for (const c of plan.cities) expect(plan.towns.some((x) => x.key === c.key)).toBe(false);
    expect(plan.towns.some((x) => /ski|ropeway/i.test(x.title))).toBe(false);
    expect(plan.towns.filter((x) => normPlace(x.title) === "gifu")).toHaveLength(1);
  });
  it("only counts a day trip's far end as a town before places are looked up", () => {
    const t = japan(); const cands = areaCandidates(t);
    const plan = foodPlan(t.days, cands, new Map());
    expect(plan.towns.map((x) => x.title)).toContain("Inuyama");
    expect(plan.towns.map((x) => x.title)).not.toContain("Hikone");
  });
});

describe("food prompts", () => {
  it("asks a big city for its own specialities, not national dishes", () => {
    const p = foodPrompt("Nagoya", 8, { kind: "city" });
    expect(p).toMatch(/unique to Nagoya/);
    expect(p).toMatch(/Leave out food found all over the country/);
    expect(p).toMatch(/"wiki"/);
  });
  it("asks a town only for what's rarely found in the big cities, and allows none", () => {
    const p = foodPrompt("Hikone", 8, { kind: "town", parent: "Shiga", bigCities: ["Shiga", "Nagoya", "Kyoto", "Osaka"] });
    expect(p).toMatch(/rarely find in Shiga or Nagoya or Kyoto or Osaka/);
    expect(p).toMatch(/reply with \[\]/);
    expect(p).toMatch(/at most 4/);
  });
});

describe("food photos (Wikipedia)", () => {
  const pg = (title: string, img = true, extra = {}) => ({ title, fullurl: `https://en.wikipedia.org/wiki/${title}`, ...(img ? { thumbnail: { source: `https://upload.wikimedia.org/x/${title}.jpg` } } : {}), ...extra });
  it("takes a result about the dish, not the city it's from", () => {
    expect(pickResult([pg("Nagoya"), pg("Hitsumabushi")], "Hitsumabushi")?.title).toBe("Hitsumabushi");
    expect(pickResult([pg("Miso katsu")], "Miso-katsu")?.title).toBe("Miso katsu");
  });
  it("skips pages without a photo, disambiguation pages and SVG drawings", () => {
    expect(pickResult([pg("Tebasaki", false)], "Tebasaki")).toBeNull();
    expect(pickResult([pg("Kishimen", true, { pageprops: { disambiguation: "" } })], "Kishimen")).toBeNull();
    expect(pickResult([{ ...pg("Uiro"), thumbnail: { source: "https://upload.wikimedia.org/x/Uiro.svg.png" } }], "Uiro")).toBeNull();
    expect(pickResult([pg("Nagoya Castle")], "Ogura toast")).toBeNull();
  });
});

describe("food plan before places are looked up", () => {
  it("files a town visited on the way under the city you're in at the time", () => {
    const t = japan(); const cands = areaCandidates(t);
    const plan = foodPlan(t.days, cands, new Map(), ["Hikone"]); // Hikone has a food list but hasn't been looked up
    const hikone = plan.towns.find((x) => x.title === "Hikone");
    expect(plan.cities.find((c) => c.key === hikone?.parent)?.title).toBe("Shiga"); // "Shiga → Nagoya": still in Shiga at 4pm
  });
});

describe("food photo lookup", () => {
  const reply = (pages: unknown[]) => new Response(JSON.stringify({ query: { pages } }), { status: 200, headers: { "content-type": "application/json" } });
  it("uses the Wikipedia article the food list named, then falls back to a search", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u); seen.push(url.searchParams.get("titles") ?? `search:${url.searchParams.get("gsrsearch")}`);
      if (url.searchParams.get("titles") === "Hitsumabushi") return reply([{ title: "Hitsumabushi", fullurl: "https://en.wikipedia.org/wiki/Hitsumabushi", thumbnail: { source: "https://upload.wikimedia.org/h.jpg" } }]);
      if (url.searchParams.get("gsrsearch")) return reply([{ title: "Nagoya", index: 1, thumbnail: { source: "https://upload.wikimedia.org/n.jpg" } }, { title: "Tebasaki", index: 2, fullurl: "https://en.wikipedia.org/wiki/Tebasaki", thumbnail: { source: "https://upload.wikimedia.org/t.jpg" } }]);
      return reply([{ title: url.searchParams.get("titles"), missing: true }]);
    });
    expect(await findPhoto({ name: "Hitsumabushi", wiki: "Hitsumabushi" })).toEqual({ url: "https://upload.wikimedia.org/h.jpg", page: "https://en.wikipedia.org/wiki/Hitsumabushi" });
    expect(await findPhoto({ name: "Tebasaki", wiki: "" })).toEqual({ url: "https://upload.wikimedia.org/t.jpg", page: "https://en.wikipedia.org/wiki/Tebasaki" });
    expect(seen).toContain("search:Tebasaki food");
    vi.unstubAllGlobals();
  });
});
