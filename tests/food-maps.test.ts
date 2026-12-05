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

const { distanceKm } = await import("@/lib/geo");
const { chooseConsistent, cleanPlace, geocode } = await import("@/server/geo");
const { describeFoods, findShops, suggestFoods } = await import("@/server/food");
const { dayCities, foodLists } = await import("@/components/trip/places");
const { newItem } = await import("@/lib/itinerary");

const AI = { keys: { gemini: ["key-food-1234"] } };
const geminiOk = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

describe("distances", () => {
  it("measures distance", () => {
    const km = distanceKm({ lat: 35.1856, lng: 136.8992 }, { lat: 35.1723, lng: 136.9087 }); // Nagoya Castle → Nagoya TV Tower
    expect(km).toBeGreaterThan(1.5); expect(km).toBeLessThan(1.9);
  });
});

describe("locating places", () => {
  it("cleans up place names before searching", () => {
    expect(cleanPlace("Fushimi Inari (go early!) - 2h")).toBe("Fushimi Inari");
    expect(cleanPlace("Visit Nijo Castle")).toBe("Nijo Castle");
    expect(cleanPlace("(If cannot get Chion In Temple) Kodaiji / Eikando")).toBe("Kodaiji");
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
    expect(r[0].point).toMatchObject({ lat: 35.1856, lng: 136.8992 });
    expect(r[1].point).toMatchObject({ lat: 35.4333 });
    expect(r[2].point).toMatchObject({ lat: 35.17, approx: true });
    const n = calls.length;
    await geocode([{ q: "Nagoya Castle", city: "Nagoya" }], AI);
    expect(calls.length).toBe(n); // remembered
  });
});

describe("telling same-named places apart", () => {
  const otsu = [{ lat: 34.9605, lng: 135.9055, importance: 0.4 }, { lat: 35.0282, lng: 135.8557, importance: 0.4 }, { lat: 35.0028, lng: 135.8403, importance: 0.3 }];
  it("picks the match that sits with the rest of the day, not the better-known one far away", () => {
    const miidera = [{ lat: 34.5701, lng: 135.5964, importance: 0.5 }, { lat: 35.0136, lng: 135.8526, importance: 0.45 }]; // Osaka-area vs Otsu
    const picks = chooseConsistent([...otsu.map((p) => [p]), miidera]);
    expect(picks[3]).toBe(1);
  });
  it("uses places already located that day as anchors", () => {
    const tofukuji = [{ lat: 35.1716, lng: 136.9550, importance: 0.3 }, { lat: 34.9769, lng: 135.7737, importance: 0.5 }]; // Nagoya vs Kyoto
    expect(chooseConsistent([tofukuji], [{ lat: 35.0056, lng: 135.7835 }, { lat: 35.0036, lng: 135.7783 }])).toEqual([1]);
  });
  it("keeps the best-known match when there's nothing to compare with", () => {
    expect(chooseConsistent([[{ lat: 1, lng: 1, importance: 0.6 }, { lat: 2, lng: 2, importance: 0.1 }]])).toEqual([0]);
  });
});

describe("food lists", () => {
  it("suggests foods as a name plus a short description, leaving out ones already listed", async () => {
    let prompt = "";
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      prompt = JSON.parse(String(init?.body)).contents[0].parts[0].text;
      return geminiOk('```json\n[{"name":"Hitsumabushi","desc":"Grilled eel over rice, eaten three ways."},{"name":"Miso katsu","desc":"Pork cutlet in red miso."},{"name":"Tebasaki (fried chicken wings)"},{"name":"Kishimen","desc":"Flat udon noodles."}]\n```');
    }));
    const r = await suggestFoods(AI, "Nagoya", ["Miso katsu", "tebasaki"]);
    expect(r).toEqual([{ name: "Hitsumabushi", desc: "Grilled eel over rice, eaten three ways.", wiki: "" }, { name: "Kishimen", desc: "Flat udon noodles.", wiki: "" }]);
    expect(prompt).toContain("Nagoya");
  });

  it("splits 'Name (explanation)' answers and describes existing foods", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => geminiOk('["Grilled eel over rice.", ""]')));
    expect(await describeFoods(AI, "Nagoya", ["Hitsumabushi", "Mystery thing"])).toEqual(["Grilled eel over rice.", ""]);
  });

  it("finds shops in one request, keeping Wikivoyage's position when the shop is listed there", async () => {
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
    const shops = await findShops(AI, "Nagoya", ["Hitsumabushi (eel rice)", "Miso katsu"]);
    expect(prompt).toContain("Atsuta Horaiken — 503 Godo-cho");
    expect(shops.map((s) => [s.name, s.food])).toEqual([["Atsuta Horaiken", "Hitsumabushi (eel rice)"], ["Yabaton Yabacho", "Miso katsu"]]);
    expect(shops[0].geo).toMatchObject({ lat: 35.1255, lng: 136.9086 });
    expect(shops[0].url).toContain("wikivoyage.org/wiki/Nagoya");
    expect(shops[1].geo).toBeNull(); // not looked up on the map
  });
});

describe("food lists", () => {
  it("knows which cities a day is in (a day trip's places are at the far end)", () => {
    expect(dayCities("Nagoya ⇄ Gifu")).toEqual(["Gifu", "Nagoya"]);
    expect(dayCities("Kyoto → Nagoya")).toEqual(["Kyoto", "Nagoya"]);
  });
  it("treats lists named after a trip city as food lists", () => {
    const trip = { title: "T", startDate: null, days: [{ id: "d", city: "Kyoto → Nagoya", hotel: "", notes: "", entries: [] }],
      extras: { currency: "", travellers: 1, todos: [], lists: [{ id: "a", title: "Nagoya", items: [] }, { id: "b", title: "Packing", items: [] }] } };
    expect(foodLists(trip).map((l) => l.title)).toEqual(["Nagoya"]);
  });
});
