import { describe, expect, it } from "vitest";
import {
  addPlaces, buzzRaw, cityKey, dots, famousRaw, fmtAt, fmtCount, groupNearby, haystack, names, needles, orderStops, proofLine, roughDays, scorePlaces, tagFor, titleCase, toKml, wikiScore,
  type RankedPlace, type SourceState, type UserPick,
} from "@/lib/discover";
import { newActivity, newDay, newItem } from "@/lib/itinerary";

const on = (total: number): SourceState => ({ state: "on", reason: "", total });
const off: SourceState = { state: "off", reason: "", total: 0 };
const place = (name: string, p: Partial<RankedPlace> = {}): RankedPlace => ({ key: name.toLowerCase(), name, local: "", blurb: "", area: "", lat: 34.67, lng: 135.5, photo: null, guides: [], videos: [], videoCount: p.videos?.length ?? 0, videoShare: 0, wiki: null, ...p });
const guides = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Guide ${i}`, url: `https://g${i}.example` }));
const videos = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `V${i}`, url: `https://v${i}.example`, channel: "", views: 1000 }));

describe("spotting a place's name in a text", () => {
  const has = (text: string, nm: string[], not: string[] = []) => names(haystack(text), needles(nm, not));
  it("ignores accents, hyphens and case, and only matches whole words", () => {
    expect(has("Start at Sensō-ji in Asakusa", ["Senso-ji"])).toBe(true);
    expect(has("start at Sensoji", ["Senso-ji"])).toBe(true);
    expect(has("Dotonboring night", ["Dotonbori"])).toBe(false);
  });
  it("finds names in Japanese or Chinese, which have no spaces", () => {
    expect(has("大阪城に行きました", ["Osaka Castle", "大阪城"])).toBe(true);
  });
  it("short names count only in capitals", () => {
    expect(has("Day 2: USJ all day", ["Universal Studios Japan", "USJ"])).toBe(true);
    expect(has("we met friends", ["The Metropolitan Museum", "MET"])).toBe(false);
  });
  it("never counts a general word or the city itself", () => {
    expect(needles(["Castle", "Osaka", "Night Market", "Osaka Castle"], ["Osaka"]).map((n) => n.v)).toEqual(["osaka castle"]);
  });
});

describe("scores", () => {
  it("more guides and more Wikipedia readers mean more famous", () => {
    const wiki = { title: "", url: "", views: 40_000 };
    expect(famousRaw({ guides: guides(9), wiki }, 10, "sights")).toBeGreaterThan(famousRaw({ guides: guides(2), wiki }, 10, "sights"));
    expect(wikiScore(300)).toBeLessThan(0.01); expect(wikiScore(200_000)).toBe(1);
  });
  it("a restaurant isn't marked down for having no Wikipedia article", () => {
    expect(famousRaw({ guides: guides(8), wiki: null }, 10, "food")).toBeGreaterThan(famousRaw({ guides: guides(8), wiki: null }, 10, "sights"));
  });
  it("dots run 0 to 5 against the top place, and weak evidence never gets five", () => {
    expect(dots(0, 1)).toBe(0); expect(dots(0.01, 1)).toBe(1); expect(dots(0.8, 0.8)).toBe(5); expect(dots(0.05, 0.05)).toBe(1);
  });
  it("tags", () => {
    expect(tagFor(5, 4)).toBe("Must-do"); expect(tagFor(1, 5)).toBe("Trending"); expect(tagFor(4, 2)).toBe("Classic"); expect(tagFor(1, 1)).toBe("");
    expect(tagFor(5, null)).toBe("Must-do"); expect(tagFor(3, null)).toBe("");
  });
  it("your links raise buzz", () => { expect(buzzRaw(0.2, 2, 40)).toBeGreaterThan(buzzRaw(0.2, 0, 40)); });
});

describe("the list", () => {
  const r = {
    category: "sights" as const,
    sources: { guides: on(10), videos: on(40), wiki: on(3), ai: on(0) },
    places: [
      place("New Park", { guides: guides(1), videos: videos(20), videoShare: 0.5 }),
      place("Big Castle", { guides: guides(10), videos: videos(24), videoShare: 0.6, wiki: { title: "", url: "", views: 50_000 } }),
      place("Old Shrine", { guides: guides(7), videos: videos(3), videoShare: 0.07, wiki: { title: "", url: "", views: 9_000 } }),
    ],
  };
  it("ranks and tags", () => {
    const s = scorePlaces(r);
    expect(s.map((p) => p.name)[0]).toBe("Big Castle");
    expect(Object.fromEntries(s.map((p) => [p.name, p.tag]))).toEqual({ "Big Castle": "Must-do", "New Park": "Trending", "Old Shrine": "Classic" });
    expect(proofLine(s[0], r.sources)).toBe("10 of 10 guides, 24 of 40 videos");
  });
  it("adds places from your links, and keeps your keep / skip", () => {
    const pick: UserPick = { placeKey: "tiny cafe", name: "Tiny Cafe", category: "sights", state: "keep", lat: 1, lng: 2, blurb: "", area: "", photo: null, links: [{ url: "https://www.tiktok.com/x", title: "t", source: "tiktok" }] };
    const s = scorePlaces(r, [pick, { ...pick, placeKey: "old shrine", name: "Old Shrine", state: "skip", links: [] }, { ...pick, category: "food", placeKey: "x" }]);
    expect(s).toHaveLength(4);
    expect(s.find((p) => p.name === "Tiny Cafe")).toMatchObject({ state: "keep", famous: 0 });
    expect(s.find((p) => p.name === "Old Shrine")!.state).toBe("skip");
  });
  it("without YouTube, buzz is unknown (not zero) and nothing is called trending", () => {
    const s = scorePlaces({ ...r, sources: { ...r.sources, videos: off } });
    expect(s.every((p) => p.buzz === null && p.tag !== "Trending")).toBe(true);
    expect(proofLine(s[0], { ...r.sources, videos: off })).toBe("10 of 10 guides");
  });
});

describe("your own balance", () => {
  const r = { category: "sights" as const, sources: { guides: on(10), videos: on(40), wiki: on(1), ai: on(0) }, places: [
    place("Old Shrine", { guides: guides(9), videos: videos(4), videoShare: 0.1 }), place("New Park", { guides: guides(1), videos: videos(30), videoShare: 0.75 }), place("Bridge", { guides: guides(6), videos: videos(20), videoShare: 0.5 }),
  ] };
  const order = (b: number) => scorePlaces(r, [], b).map((p) => p.name);
  it("all Famous, all Buzz, and in between", () => {
    expect(order(0)).toEqual(["Old Shrine", "Bridge", "New Park"]);
    expect(order(100)).toEqual(["New Park", "Bridge", "Old Shrine"]);
    expect(order(45)[0]).toBe("Bridge");
  });
  it("moves the order, never the scores", () => {
    const dotsOf = (b: number) => Object.fromEntries(scorePlaces(r, [], b).map((p) => [p.name, [p.famous, p.buzz, p.tag]]));
    expect(dotsOf(0)).toEqual(dotsOf(100));
  });
});

describe("capitals", () => {
  it("first letters of city and country names", () => {
    expect(["nagoya", "ho chi minh city", "south korea", "isle of man", "the hague", "são paulo", "NYC", "nagoya, japan", "stratford-upon-avon", "côte d'ivoire", "大阪", "straße", ""].map(titleCase))
      .toEqual(["Nagoya", "Ho Chi Minh City", "South Korea", "Isle of Man", "The Hague", "São Paulo", "NYC", "Nagoya, Japan", "Stratford-Upon-Avon", "Côte D'ivoire", "大阪", "Straße", ""]);
  });
  it("never changes the length, so the cursor can stay put", () => { for (const s of ["ßa ßb", "ŉa", "of the of", "  two  spaces "]) expect(titleCase(s)).toHaveLength(s.length); });
});

describe("countries", () => {
  it("orders the stops along the shortest line", () => {
    const s = orderStops([{ c: "Osaka", lat: 34.69, lng: 135.5 }, { c: "Tokyo", lat: 35.68, lng: 139.76 }, { c: "Hiroshima", lat: 34.39, lng: 132.45 }, { c: "Kyoto", lat: 35.01, lng: 135.76 }]).map((x) => x.c);
    expect([s.join(), [...s].reverse().join()]).toContain("Tokyo,Kyoto,Osaka,Hiroshima");
  });
  it("rough trip length", () => { expect(roughDays([{ n: 3 }, { n: 3 }, { n: 1 }, { n: 2 }, { n: 1 }])).toBe(9); });
});

describe("into a trip", () => {
  const spots = [["dotonbori", 34.6687, 135.5013], ["kuromon", 34.6654, 135.5064], ["shinsekai", 34.6525, 135.5063], ["umeda sky", 34.7053, 135.4896], ["grand green", 34.705, 135.4945], ["hankyu", 34.7027, 135.4987]].map(([key, lat, lng]) => ({ key: String(key), lat: Number(lat), lng: Number(lng) }));
  it("groups places that are close together", () => {
    const g = groupNearby(spots, 2, 3).map((x) => x.map((p) => p.key).sort().join()).sort();
    expect(g).toEqual(["dotonbori,kuromon,shinsekai", "grand green,hankyu,umeda sky"]);
    expect(groupNearby(spots, 1)).toHaveLength(1);
    expect(groupNearby([], 3)).toEqual([]);
  });
  const key = (t: string, c: string) => `v3|${t}|${c}`.toLowerCase();
  it("adds one block per day, skips what's already there, and can add days", () => {
    const d1 = { ...newDay("Osaka"), entries: [{ ...newActivity("09:00", "Morning"), items: [newItem("Osaka Castle")] }] };
    const add = (name: string, day: number) => ({ name, area: "Namba", blurb: "b", lat: 1, lng: 2, day });
    const r = addPlaces([d1], [add("Osaka castle", 0), add("Dotonbori", 0), add("Shinsekai", 1)], "Osaka", key, (c) => c);
    expect(r.added).toBe(2);
    expect(r.days).toHaveLength(2);
    expect(r.days[0].entries).toHaveLength(2);
    expect(r.days[0].entries[1]).toMatchObject({ kind: "activity", title: "Namba", items: [{ text: "Dotonbori", geo: { lat: 1, lng: 2, q: "v3|dotonbori|osaka" } }] });
    expect(r.days[1].city).toBe("Osaka");
    expect(addPlaces([newDay("Osaka")], [add("A", 0), { ...add("B", 0), area: "Umeda" }], "Osaka", key, (c) => c).days[0].entries[0]).toMatchObject({ title: "Osaka" }); // two areas: named after neither
    expect(d1.entries).toHaveLength(1); // the original isn't changed
  });
  it("makes a file Google My Maps can read", () => {
    const k = toKml("Osaka", [{ name: "Tom & Jerry's <Bar>", blurb: "", lat: 34.5, lng: 135.5, category: "food" }]);
    expect(k).toContain("<name>Tom &amp; Jerry&apos;s &lt;Bar&gt;</name>"); expect(k).toContain("<coordinates>135.5,34.5,0</coordinates>");
  });
  it("small formats", () => { expect([fmtCount(950), fmtCount(12_400), fmtCount(1_250_000), fmtAt(252), fmtAt(3725)]).toEqual(["950", "12K", "1.3M", "4:12", "1:02:05"]); expect(cityKey("São Paulo", "BR")).toBe("sao-paulo|br"); });
});
