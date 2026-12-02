import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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

beforeAll(() => { process.env.NOMINATIM_GAP_MS = "0"; process.env.PHOTON_GAP_MS = "0"; });
afterEach(() => { vi.unstubAllGlobals(); store.clear(); });

const { minutesForDistance, estimateByDistance } = await import("@/server/travel-times");

describe("travel time from the distance", () => {
  it("gives sensible door-to-door times for each way of travelling", () => {
    expect(minutesForDistance(1, "walk")).toBe(15); // 1.3 km on foot
    expect(minutesForDistance(5, "subway")).toBe(20);
    expect(minutesForDistance(110, "train")).toBe(140); // Nagoya → Takayama is ~2h20 by Limited Express
    expect(minutesForDistance(330, "shinkansen")).toBe(130); // Tokyo → Kyoto ~2h15
    expect(minutesForDistance(0.05, "walk")).toBeNull(); // same spot
    expect(minutesForDistance(800, "flight")).toBeNull();
    for (const mode of ["walk", "train", "bus", "car", "taxi", "ferry", "cablecar", "other"] as const) {
      expect(minutesForDistance(3, mode)! % 5).toBe(0);
      expect(minutesForDistance(30, mode)!).toBeGreaterThan(minutesForDistance(3, mode)!);
    }
  });

  it("finds both ends on OpenStreetMap (around the day's cities) and works out the time", async () => {
    const at: Record<string, [number, number]> = {
      nagoya: [35.1709, 136.8815], takayama: [36.1408, 137.2522], "nagoya castle": [35.1856, 136.8992],
    };
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const q = new URL(u).searchParams.get("q") ?? "";
      calls.push(q);
      const name = q.split(",")[0].trim().toLowerCase();
      const p = at[name];
      return new Response(JSON.stringify(p ? [{ lat: String(p[0]), lon: String(p[1]), importance: 0.8 }] : []), { status: 200 });
    });
    const r = await estimateByDistance([
      { from: "Nagoya", to: "Takayama", mode: "train", city: "Nagoya", cities: ["Nagoya", "Takayama"] },
      { from: "Nagoya", to: "Nagoya Castle", mode: "subway", city: "Nagoya", cities: ["Nagoya"] },
      { from: "Nowhere Café", to: "Nagoya", mode: "walk", city: "Nagoya", cities: ["Nagoya"] },
    ]);
    expect(r.error).toBeUndefined();
    expect(r.results[0].minutes).toBeGreaterThan(100);
    expect(r.results[0].minutes).toBeLessThan(200);
    expect(r.results[0].note).toMatch(/km apart/);
    expect(r.results[1].minutes).toBeGreaterThanOrEqual(10);
    expect(r.results[1].minutes).toBeLessThanOrEqual(20);
    expect(r.results[2].minutes).toBeNull(); // one end not on the map: left for you to type
    expect(calls.some((q) => q.startsWith("Takayama"))).toBe(true);
  });

  it("says to try again when the map lookups fail (offline / busy)", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    const r = await estimateByDistance([{ from: "A", to: "B", mode: "walk", city: "Kyoto" }]);
    expect(r.results[0].minutes).toBeNull();
    expect(r.error).toMatch(/Press again/);
  });
});
