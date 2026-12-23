import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, down, seen, world } from "./fixtures/discover-world";

const store = new Map<string, { key: string; found: boolean; data: unknown; updatedAt: Date }>();
const picks: Record<string, unknown>[] = [];
vi.mock("@/lib/db", () => ({
  db: {
    priceCache: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.map((k) => store.get(k)).filter(Boolean),
      findUnique: async ({ where }: { where: { key: string } }) => store.get(where.key) ?? null,
      upsert: async ({ where, create }: { where: { key: string }; create: { found: boolean; data: unknown } }) => { store.set(where.key, { key: where.key, found: create.found, data: JSON.parse(JSON.stringify(create.data)), updatedAt: new Date() }); },
    },
    discoverPick: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => picks.filter((p) => Object.entries(where).every(([k, v]) => p[k] === v)),
      findUnique: async ({ where }: { where: { userId_cityKey_category_placeKey: Record<string, unknown> } }) => picks.find((p) => Object.entries(where.userId_cityKey_category_placeKey).every(([k, v]) => p[k] === v)) ?? null,
      upsert: async ({ where, create, update }: { where: { userId_cityKey_category_placeKey: Record<string, unknown> }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const p = picks.find((x) => Object.entries(where.userId_cityKey_category_placeKey).every(([k, v]) => x[k] === v));
        if (p) Object.assign(p, update); else picks.push({ ...create });
      },
    },
  },
}));

beforeAll(() => { process.env.NOMINATIM_GAP_MS = "0"; process.env.PHOTON_GAP_MS = "0"; });
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(world)); });
afterEach(() => { vi.unstubAllGlobals(); store.clear(); picks.length = 0; down.clear(); calls.length = 0; seen.prompts.length = 0; });

const { pickPlace, resolvePlace } = await import("@/server/discover/city");
const { buildRanking, countryRanking, guideDigest, knownRanking } = await import("@/server/discover/rank");
const { parseChapters, pickPhoto } = await import("@/server/discover/sources");
const { parseLink, readLink } = await import("@/server/discover/link");
const { pickedCities, savePicks } = await import("@/server/discover/picks");
const { scorePlaces } = await import("@/lib/discover");

let n = 0;
/** a fresh AI key each time, so one test's failures don't rest a key for the next */
const AI = (s: { youtube?: string; tavily?: string } = { youtube: "yt", tavily: "tv" }) => ({ keys: { gemini: [`key-disc-${++n}`] }, sources: s });
const osaka = async () => { const r = await resolvePlace("osaka"); if (r?.kind !== "city") throw new Error("no city"); return r.city; };

describe("what was typed", () => {
  it("tells a city from a country", async () => {
    expect(await resolvePlace("Osaka")).toMatchObject({ kind: "city", city: { key: "osaka|jp", name: "Osaka", country: "Japan" } });
    expect(await resolvePlace("Japan")).toMatchObject({ kind: "country", cc: "jp" });
    expect(await resolvePlace("Qwertyville")).toBeNull();
  });
  it("Singapore is a city, and the famous Paris wins over the small one", () => {
    expect(pickPlace([{ lat: "1.3", lon: "103.8", name: "Singapore", addresstype: "country", importance: 0.9, address: { country: "Singapore", country_code: "sg" } }], "singapore")).toMatchObject({ kind: "city", city: { cc: "sg" } });
    const at = (cc: string, importance: number) => ({ lat: "1", lon: "1", name: "Paris", addresstype: "city", importance, address: { country: cc, country_code: cc } });
    expect(pickPlace([at("us", 0.5), at("fr", 0.89)], "paris")).toMatchObject({ city: { cc: "fr" } });
  });
});

describe("reading sources", () => {
  it("finds the chapters of a video however they're written", () => {
    expect(parseChapters("0:00 Intro\n4:12 - Dotonbori\n[1:02:05] Osaka Castle\nShinsekai 7:40\n• 9:01 Umeda\nno time here\n3:00 - 4:10 Namba")).toEqual([
      { at: 0, text: "Intro" }, { at: 252, text: "Dotonbori" }, { at: 3725, text: "Osaka Castle" }, { at: 460, text: "Shinsekai" }, { at: 541, text: "Umeda" }, { at: 180, text: "Namba" },
    ]);
  });
  it("keeps a guide's headings, or its text when it has none", () => {
    expect(guideDigest("# Top\n## 1. [Osaka Castle](https://x)\nlong\n**Dotonbori**\n2. Shinsekai\n### Umeda\n")).toBe("Top | 1. Osaka Castle | Dotonbori | 2. Shinsekai | Umeda");
    expect(guideDigest("Just prose about Osaka Castle.")).toContain("Osaka Castle");
  });
});

describe("photos for places without an article", () => {
  const f = (title: string, index: number, mime = "image/jpeg") => ({ title: `File:${title}`, index, imageinfo: [{ thumburl: `https://t/${index}`, descriptionurl: `https://p/${index}`, mime }] });
  const who = (name: string) => ({ name, local: "", aliases: [] });
  it("takes a photo only when its file name says it's that place", () => {
    expect(pickPhoto([f("Osaka street food.jpg", 1), f("Takoyaki_Wanaka_Sennichimae.jpg", 2)], who("Takoyaki Wanaka"), "Osaka")).toEqual({ url: "https://t/2", page: "https://p/2" });
    expect(pickPhoto([f("Takoyaki Wanaka logo.png", 1, "image/png"), f("Takoyaki Wanaka.pdf", 2, "application/pdf")], who("Takoyaki Wanaka"), "Osaka")).toBeNull();
  });
  it("a one-word name also needs the city", () => {
    expect(pickPhoto([f("Mizuno Katsunari statue.jpg", 1)], who("Mizuno"), "Osaka")).toBeNull();
    expect(pickPhoto([f("Mizuno okonomiyaki, Osaka.jpg", 1)], who("Mizuno"), "Osaka")).not.toBeNull();
  });
});

describe("a city's ranking", () => {
  it("counts guides and videos itself, drops what no source names, and tells famous from trending", async () => {
    const r = await buildRanking(AI(), await osaka(), "sights");
    expect(r.sources).toMatchObject({ guides: { state: "on", total: 11 }, videos: { state: "on", total: 40 }, wiki: { state: "on" }, ai: { state: "on" } });
    const by = new Map(scorePlaces(r).map((p) => [p.name, p]));
    expect(by.has("Invented Tower")).toBe(false);
    expect(by.get("Osaka Castle")).toMatchObject({ tag: "Must-do", videoCount: 24, wiki: { views: 52000 } });
    expect(by.get("Osaka Castle")!.guides).toHaveLength(11); // 10 websites + Wikivoyage
    expect(by.get("Dotonbori")!.guides).toHaveLength(10); // some call it Dotombori
    expect(by.get("Grand Green Osaka")).toMatchObject({ tag: "Trending", videoCount: 27 });
    expect(by.get("Sumiyoshi Taisha")!.tag).toBe("Classic");
    expect(by.get("Dotonbori")!.videos[0]).toMatchObject({ at: 72, url: expect.stringContaining("&t=72s") });
    expect(r.places.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))).toBe(true);
    expect(by.get("Dotonbori")!.photo?.url).toContain("/photo/Dotonbori");
  });
  it("is remembered, and looked up again when a source is added", async () => {
    const ai = AI({ tavily: "tv" }), city = await osaka();
    await buildRanking(ai, city, "sights");
    const before = calls.length;
    expect((await knownRanking(ai, city, "sights"))?.places.length).toBeGreaterThan(5);
    expect(calls.length).toBe(before);
    expect(await knownRanking({ ...ai, sources: { tavily: "tv", youtube: "new" } }, city, "sights")).toBeNull();
  });
  it("works with no keys at all, from Wikivoyage and Wikipedia", async () => {
    const r = await buildRanking({}, await osaka(), "sights");
    expect(r.sources).toMatchObject({ guides: { state: "off" }, videos: { state: "off" }, ai: { state: "off" } });
    const s = scorePlaces(r);
    expect(s[0].name).toBe("Universal Studios Japan"); // most read
    expect(s.every((p) => p.buzz === null)).toBe(true);
    expect(s[0].blurb).toBe("Theme park, needs a full day");
    expect(calls).not.toContain("ai");
  });
  it("carries on when a source is down, says so, and tries again after an hour", async () => {
    down.add("youtube");
    const ai = AI(), city = await osaka();
    const r = await buildRanking(ai, city, "food");
    expect(r.sources.videos).toMatchObject({ state: "failed" });
    expect(r.places.map((p) => p.name)).toContain("Mizuno");
    expect(r.places.find((p) => p.name === "Takoyaki Wanaka")?.photo?.page).toContain("commons.wikimedia.org"); // no article: from Commons
    const kept = [...store.values()].find((x) => x.key.startsWith("disc|"))!;
    expect(await knownRanking(ai, city, "food")).not.toBeNull();
    kept.updatedAt = new Date(Date.now() - 2 * 3600_000);
    expect(await knownRanking(ai, city, "food")).toBeNull();
  });
  it("two people asking at once share one lookup", async () => {
    const ai = AI(), city = await osaka();
    await Promise.all([buildRanking(ai, city, "shops"), buildRanking(ai, city, "shops")]);
    expect(calls.filter((c) => c === "tavily")).toHaveLength(1);
  });
});

describe("a country", () => {
  it("top 10 with the cities to see them from, and nothing invented", async () => {
    const c = await countryRanking(AI(), "Japan", "jp", async () => {});
    expect(c.top).toHaveLength(10);
    expect(c.top.map((t) => t.name)).not.toContain("Invented Palace");
    expect(c.stops.reduce((s, x) => s + x.n, 0)).toBe(10);
    const line = c.stops.map((s) => s.city).join();
    expect([line, [...c.stops].reverse().map((s) => s.city).join()]).toContain("Tokyo,Kyoto,Nara,Osaka,Hiroshima");
    expect(c.top.find((t) => t.name === "teamLab Planets")?.tag).toBe("Trending");
  });
});

describe("a pasted video", () => {
  it("only ever opens TikTok, YouTube and Instagram", () => {
    expect(parseLink("look https://vt.tiktok.com/ZSabc/ wow")).toMatchObject({ source: "tiktok", short: true });
    expect(parseLink("https://www.youtube.com/shorts/abcDEF12345?si=x")).toEqual({ source: "youtube", id: "abcDEF12345", url: "https://www.youtube.com/watch?v=abcDEF12345" });
    expect(parseLink("https://youtu.be/abcDEF12345?t=3")).toMatchObject({ id: "abcDEF12345" });
    expect(parseLink("instagram.com/reel/abc/?igsh=1")).toEqual({ source: "instagram", url: "https://www.instagram.com/reel/abc/" });
    for (const bad of ["https://evil.example/tiktok.com", "https://tiktok.com.evil.example/x", "http://localhost:3000", "https://tiktok.com:8443/x", "https://a@tiktok.com/x", "nonsense"]) expect(parseLink(bad)).toBeNull();
  });
  it("reads a TikTok's caption, puts places on the map, and is honest about the rest", async () => {
    const r = await readLink(AI(), { url: "https://vm.tiktok.com/ZSabc/", city: await osaka() });
    expect(r.link).toMatchObject({ source: "tiktok", url: "https://www.tiktok.com/@traveller/video/7123456789012345678" });
    expect(r.places.map((p) => [p.name, p.category, p.city.name])).toEqual([["Kuromon Ichiba Market", "food", "Osaka"], ["Shinsekai", "sights", "Osaka"]]);
    expect(r.notFound).toEqual(["Nowhere Bar"]);
    expect(r.unnamed).toEqual(["a takoyaki stall"]);
  });
  it("asks for a caption or screenshot when Instagram gives nothing", async () => {
    await expect(readLink(AI(), { url: "https://www.instagram.com/reel/abc/" })).rejects.toThrow(/Paste the caption/);
    expect((await readLink(AI(), { url: "https://www.instagram.com/reel/abc/", text: "Kuromon!", city: await osaka() })).places).toHaveLength(2);
  });
  it("sends screenshots to the AI as pictures", async () => {
    const f = vi.fn(world); vi.stubGlobal("fetch", f);
    await readLink(AI(), { images: [{ mime: "image/jpeg", data: "aGk=" }], city: await osaka() });
    const sent = f.mock.calls.map((c) => String((c[1] as RequestInit | undefined)?.body ?? "")).find((b) => b.includes("inlineData"))!;
    expect(JSON.parse(sent).contents[0].parts[0]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "aGk=" } });
  });
});

describe("keep and skip", () => {
  it("remembers both, and counts a video once however often it's pasted", async () => {
    const city = await osaka();
    const spot = { key: "shinsekai", name: "Shinsekai", category: "sights" as const, lat: 1, lng: 2, blurb: "", area: "", photo: null };
    const link = { url: "https://www.tiktok.com/@a/video/1", title: "t", source: "tiktok" as const };
    await savePicks("u1", city, [{ ...spot, state: "keep", link }]);
    const p = await savePicks("u1", city, [{ ...spot, link }]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ state: "keep", links: [link] });
    expect(await pickedCities("u1")).toMatchObject([{ kept: 1, city: { name: "Osaka" } }]);
    await savePicks("u1", city, [{ ...spot, state: "skip" }]);
    expect(await pickedCities("u1")).toEqual([]);
  });
});
