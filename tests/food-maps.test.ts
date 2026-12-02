import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// in-memory PriceCache instead of Postgres
const store = new Map<string, { key: string; found: boolean; data: unknown; updatedAt: Date }>();
vi.mock("@/lib/db", () => ({
  db: {
    priceCache: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.map((k) => store.get(k)).filter(Boolean),
      findUnique: async ({ where }: { where: { key: string } }) => store.get(where.key) ?? null,
      upsert: async ({ where, create }: { where: { key: string }; create: { found: boolean; data: unknown } }) => {
        store.set(where.key, { key: where.key, found: create.found, data: create.data, updatedAt: new Date() });
      },
    },
  },
}));

beforeAll(() => { process.env.NOMINATIM_GAP_MS = "0"; process.env.PHOTON_GAP_MS = "0"; });
afterEach(() => { vi.unstubAllGlobals(); store.clear(); });

const { distanceKm, fmtNear, mealAt, walkMinutes } = await import("@/lib/geo");
const { cleanPlace, geocode } = await import("@/server/geo");
const { findShops, suggestFoods } = await import("@/server/food");
const { dayCities, placesNear, plannedPlaces, shopsNearDay, foodLists } = await import("@/components/trip/places");
const { newItem } = await import("@/lib/itinerary");

const AI = { keys: { gemini: ["key-food-1234"] } };
const geminiOk = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

describe("distances and meals", () => {
  it("measures distance and walking time", () => {
    const castle = { lat: 35.1856, lng: 136.8992 }, tower = { lat: 35.1723, lng: 136.9087 }; // Nagoya Castle → Nagoya TV Tower
    const km = distanceKm(castle, tower);
    expect(km).toBeGreaterThan(1.5); expect(km).toBeLessThan(1.9);
    expect(walkMinutes(0.4)).toBe(7);
    expect(fmtNear(0.4)).toBe("7 min walk");
    expect(fmtNear(5)).toBe("5.0 km away");
  });
  it("names the meal a time suits", () => {
    expect(["08:00", "12:15", "15:30", "19:00", "22:30", "01:00"].map(mealAt)).toEqual(["breakfast", "lunch", "tea break", "dinner", "supper", "supper"]);
    expect(mealAt("")).toBeNull();
  });
});

describe("locating places", () => {
  it("cleans up place names before searching", () => {
    expect(cleanPlace("Fushimi Inari (go early!) - 2h")).toBe("Fushimi Inari");
    expect(cleanPlace("Visit Nijo Castle")).toBe("Nijo Castle");
  });

  it("uses OpenStreetMap, keeps results near the city, tries the other city of a day trip, asks the AI last and remembers", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      const u = new URL(url);
      const q = u.searchParams.get("q") ?? "";
      if (u.host.includes("nominatim")) {
        if (q === "Nagoya") return json([{ lat: "35.18", lon: "136.90" }]);
        if (q === "Gifu") return json([{ lat: "35.42", lon: "136.76" }]);
        if (q === "Nagoya Castle, Nagoya") return json([{ lat: "34.69", lon: "135.52", display_name: "Osaka Castle" }, { lat: "35.1856", lon: "136.8992", display_name: "Nagoya Castle" }]); // first is too far
        if (q === "Gifu Castle, Gifu") return json([{ lat: "35.4333", lon: "136.7822" }]);
        return json([]);
      }
      if (u.host.includes("photon")) return json({ features: [] });
      return geminiOk('[{"n":1,"lat":35.17,"lng":136.91}]'); // AI
    }));
    const r = await geocode([
      { q: "Nagoya Castle", city: "Nagoya" },
      { q: "Gifu Castle", city: "Nagoya", alts: ["Gifu"] },
      { q: "Secret Cafe", city: "Nagoya" },
    ], AI);
    expect(r[0]).toMatchObject({ lat: 35.1856, lng: 136.8992 });
    expect(r[1]).toMatchObject({ lat: 35.4333 });
    expect(r[2]).toMatchObject({ lat: 35.17, approx: true });
    const n = calls.length;
    await geocode([{ q: "Nagoya Castle", city: "Nagoya" }], AI);
    expect(calls.length).toBe(n); // remembered
  });
});

describe("food lists", () => {
  it("suggests foods in the user's style, leaving out ones already listed", async () => {
    let prompt = "";
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      prompt = JSON.parse(String(init?.body)).contents[0].parts[0].text;
      return geminiOk('```json\n["Hitsumabushi (eel rice)", "Miso katsu", "Tebasaki (fried chicken wings)", "Kishimen (flat noodles)"]\n```');
    }));
    const r = await suggestFoods(AI, "Nagoya", ["Miso katsu", "tebasaki"]);
    expect(r).toEqual(["Hitsumabushi (eel rice)", "Kishimen (flat noodles)"]);
    expect(prompt).toContain("Nagoya");
    expect(prompt).toContain('"Hitsumabushi (eel rice)"');
  });

  it("finds shops, using Wikivoyage positions when the shop is listed there, and locating the others", async () => {
    let prompt = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      if (u.host.includes("wikivoyage")) {
        if (u.searchParams.get("list") === "search") return json({ query: { search: [{ title: "Nagoya" }] } });
        if (u.searchParams.get("list") === "allpages") return json({ query: { allpages: [] } });
        return json({ query: { pages: [{ title: "Nagoya", revisions: [{ slots: { main: { content: "==Eat==\n* {{eat | name=Atsuta Horaiken | address=503 Godo-cho | lat=35.1255 | long=136.9086 | content=The original hitsumabushi.}}" } } }] }] } });
      }
      if (u.host.includes("nominatim")) {
        const q = u.searchParams.get("q") ?? "";
        if (q === "Nagoya") return json([{ lat: "35.18", lon: "136.90" }]);
        if (q.startsWith("Yabaton")) return json([{ lat: "35.1631", lon: "136.9068" }]);
        return json([]);
      }
      if (u.host.includes("photon")) return json({ features: [] });
      prompt = JSON.parse(String(init?.body)).contents[0].parts[0].text;
      return geminiOk('[{"n":1,"name":"Atsuta Horaiken","area":"Atsuta","price":"¥4,000"},{"n":2,"name":"Yabaton Yabacho","area":"Sakae","address":"3-6-18 Osu","note":"Order the waraji katsu"}]');
    }));
    const shops = await findShops(AI, "Nagoya", ["Hitsumabushi (eel rice)", "Miso katsu"], ["Nagoya Castle"]);
    expect(prompt).toContain("Atsuta Horaiken — 503 Godo-cho");
    expect(prompt).toContain("Nagoya Castle");
    expect(shops.map((s) => [s.name, s.food])).toEqual([["Atsuta Horaiken", "Hitsumabushi (eel rice)"], ["Yabaton Yabacho", "Miso katsu"]]);
    expect(shops[0].geo).toMatchObject({ lat: 35.1255, lng: 136.9086 });
    expect(shops[0].url).toContain("wikivoyage.org/wiki/Nagoya");
    expect(shops[1].geo).toMatchObject({ lat: 35.1631 });
  });
});

describe("food near your plans", () => {
  const item = (text: string, lat: number, lng: number, city: string) => ({ ...newItem(text), geo: { lat, lng, q: `${text}|${city}`.toLowerCase(), approx: false } });
  const trip = {
    title: "T", startDate: "2026-12-24",
    days: [
      { id: "d1", city: "Kyoto → Nagoya", hotel: "", notes: "", entries: [{ id: "e1", kind: "activity" as const, time: "11:00", endTime: "12:30", title: "Castle", notes: "", items: [item("Nagoya Castle", 35.1856, 136.8992, "Kyoto")] }] },
      { id: "d2", city: "Nagoya ⇄ Gifu", hotel: "", notes: "", entries: [{ id: "e2", kind: "activity" as const, time: "18:00", endTime: "", title: "", notes: "", items: [item("Gifu Castle", 35.4333, 136.7822, "Gifu")] }] },
    ],
    extras: {
      currency: "¥", travellers: 1, todos: [], lists: [
        { id: "l1", title: "Nagoya", items: [{ id: "f", text: "Miso katsu", done: false }], shops: [{ id: "s1", name: "Near castle", food: "Miso katsu", area: "", address: "", hours: "", price: "", note: "", url: "", done: false, geo: { lat: 35.1840, lng: 136.9010, q: "", approx: false } }] },
        { id: "l2", title: "Packing", items: [], shops: [] },
      ],
    },
  };
  it("knows which cities a day is in (a day trip's places are at the far end)", () => {
    expect(dayCities("Nagoya ⇄ Gifu")).toEqual(["Gifu", "Nagoya"]);
    expect(dayCities("Kyoto → Nagoya")).toEqual(["Kyoto", "Nagoya"]);
  });
  it("finds shops near each day's places, with the meal the visit time suits", () => {
    const planned = plannedPlaces(trip.days);
    expect(planned.map((p) => [p.name, p.day, p.meal])).toEqual([["Nagoya Castle", 0, "lunch"], ["Gifu Castle", 1, "dinner"]]);
    const near = shopsNearDay(trip, 0, planned);
    expect(near).toHaveLength(1);
    expect(near[0].near.place.name).toBe("Nagoya Castle");
    expect(near[0].near.km).toBeLessThan(0.3);
    expect(shopsNearDay(trip, 1, planned)).toHaveLength(0);
    expect(placesNear(trip.extras.lists[0].shops[0], planned).map((n) => n.place.name)).toEqual(["Nagoya Castle"]);
    expect(foodLists(trip).map((l) => l.title)).toEqual(["Nagoya"]);
  });
});
