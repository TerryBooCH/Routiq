import { afterEach, describe, expect, it, vi } from "vitest";

// in-memory PriceCache instead of Postgres
const store = new Map<string, { key: string; found: boolean; data: unknown; updatedAt: Date }>();
vi.mock("@/lib/db", () => ({
  db: {
    priceCache: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.map((k) => store.get(k)).filter(Boolean),
      upsert: async ({ where, create }: { where: { key: string }; create: { found: boolean; data: unknown } }) => {
        store.set(where.key, { key: where.key, found: create.found, data: create.data, updatedAt: new Date() });
      },
    },
  },
}));

const { lookupEntries, lookupOne } = await import("@/server/prices");
const { POOLS } = await import("@/server/ai/pool");

const AI = { keys: { gemini: ["key-test-1234"] } };
const geminiOk = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://g.example/src", title: "src" } }] } }] }), { status: 200 });

afterEach(() => { vi.unstubAllGlobals(); store.clear(); for (const p of Object.values(POOLS)) { p.rests.clear(); p.used.clear(); } });

describe("entry prices, efficiently", () => {
  it("asks for every place in a city in ONE request, and each place only once", async () => {
    const prompts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      prompts.push(JSON.parse(String(init?.body)).contents[0].parts[0].text);
      return geminiOk('```json\n[{"n":1,"found":true,"amount":500,"currency":"JPY","note":"adult","source":"https://castle.example"},{"n":2,"found":true,"amount":0,"currency":"JPY","note":"free"},{"n":3,"found":false,"note":"not a place you enter"}]\n```');
    }));
    const r = await lookupEntries(AI, [
      { place: "Nagoya Castle", city: "Nagoya" },
      { place: "Osu Kannon", city: "Nagoya" },
      { place: "nagoya castle", city: "Nagoya" }, // same place on another day
      { place: "Dinner with friends", city: "Nagoya" },
    ], "JPY");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("1. Nagoya Castle");
    expect(prompts[0]).not.toContain("4.");
    expect(r.requests).toBe(1);
    expect(r.results.map((x) => (x.found ? x.amount : null))).toEqual([500, 0, 500, null]);
    expect(r.results[0].found && r.results[0].sources[0].url).toBe("https://castle.example");
  });

  it("remembers answers, including 'not found', so a second run makes no request", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { calls++; return geminiOk('[{"n":1,"found":true,"amount":12},{"n":2,"found":false}]'); }));
    const places = [{ place: "Museum A", city: "Perth" }, { place: "Somewhere vague", city: "Perth" }];
    await lookupEntries(AI, places, "AUD");
    const again = await lookupEntries(AI, places, "AUD");
    expect(calls).toBe(1);
    expect(again.requests).toBe(0);
    expect(again.cached).toBe(2);
    // the single-row search button uses the same memory
    expect(await lookupOne(AI, { kind: "entry", place: "Museum A", city: "Perth", currency: "AUD" })).toMatchObject({ found: true, amount: 12, cached: true });
    expect(calls).toBe(1);
  });

  it("splits by city and into batches of 8", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { calls++; return geminiOk("[]"); }));
    const places = [...Array.from({ length: 10 }, (_, i) => ({ place: `Kyoto spot ${i}`, city: "Kyoto" })), { place: "Osaka Castle", city: "Osaka" }];
    const r = await lookupEntries(AI, places, "JPY");
    expect(calls).toBe(3); // Kyoto 8 + Kyoto 2 + Osaka 1
    expect(r.requests).toBe(3);
  });

  it("doesn't remember failures, so they can be retried", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: 400, message: "API key not valid." } }), { status: 400 })));
    const r = await lookupEntries(AI, [{ place: "Tower", city: "Tokyo" }], "JPY");
    expect(r.results[0]).toMatchObject({ found: false });
    expect(!r.results[0].found && r.results[0].note).toMatch(/Price search failed: .*invalid/);
    expect(store.size).toBe(0);
  });
});
