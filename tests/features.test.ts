import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { merge3 } from "@/lib/merge";
import { closedOn, newItem, parseDays, parseExtras } from "@/lib/itinerary";
import { matchScore, parseListings } from "@/server/wikivoyage";
import { parseInfo } from "@/server/prices";
import { patchFor, NOT_A_PLACE } from "@/components/trip/lookups";

const day = (id: string, items: { id: string; text: string; cost?: number | null }[], city = "Kyoto") =>
  ({ id, city, hotel: "", notes: "", entries: [{ id: `e-${id}`, kind: "activity", time: "", endTime: "", title: "", notes: "", items: items.map((i) => ({ ...newItem(i.text), id: i.id, cost: i.cost ?? null })) }] });

describe("merging edits from two devices", () => {
  const base = { title: "Japan", startDate: "2026-12-20", days: [day("d1", [{ id: "a", text: "Kinkaku-ji" }]), day("d2", [{ id: "b", text: "Fushimi Inari" }])], extras: { currency: "¥", todos: [], lists: [] } };

  it("keeps both sides' changes when they touch different things", () => {
    const mine = structuredClone(base); mine.days[0].entries[0].items[0].cost = 500; // priced here
    const theirs = structuredClone(base); theirs.title = "Japan 2026"; theirs.days[1].entries[0].items.push({ ...newItem("Tofuku-ji"), id: "c" }); // renamed + added there
    const { value, conflicts } = merge3(base, mine, theirs);
    expect(conflicts).toBe(0);
    expect(value.title).toBe("Japan 2026");
    expect(value.days[0].entries[0].items[0].cost).toBe(500);
    expect(value.days[1].entries[0].items.map((i) => i.text)).toEqual(["Fushimi Inari", "Tofuku-ji"]);
  });

  it("adds from both sides, deletes stay deleted, and same-field edits keep this device's value", () => {
    const mine = structuredClone(base);
    mine.days.push(day("d3", [{ id: "x", text: "Nara" }])); // new day here
    mine.title = "Mine";
    const theirs = structuredClone(base);
    theirs.days.splice(0, 1); // day 1 deleted there
    theirs.title = "Theirs";
    const { value, conflicts } = merge3(base, mine, theirs);
    expect(value.days.map((d) => d.id)).toEqual(["d2", "d3"]);
    expect(value.title).toBe("Mine");
    expect(conflicts).toBe(1);
  });

  it("an item deleted there but edited here is kept", () => {
    const mine = structuredClone(base); mine.days[1].entries[0].items[0].text = "Fushimi Inari Taisha";
    const theirs = structuredClone(base); theirs.days[1].entries[0].items = [];
    expect(merge3(base, mine, theirs).value.days[1].entries[0].items.map((i) => i.text)).toEqual(["Fushimi Inari Taisha"]);
  });
});

describe("opening days", () => {
  const it2 = { closedDays: [1], closedRanges: [{ from: "12-29", to: "01-03" }] };
  it("warns on a closing weekday and over New Year (ranges that wrap the year)", () => {
    expect(closedOn(it2, new Date("2026-12-21T00:00:00Z"))).toBe("Usually closed on Mondays"); // a Monday
    expect(closedOn(it2, new Date("2026-12-22T00:00:00Z"))).toBe("");
    expect(closedOn(it2, new Date("2027-01-02T00:00:00Z"))).toMatch(/^Usually closed 29 Dec – 3 Jan/);
    expect(closedOn(it2, null)).toBe("");
  });
  it("reads the AI's answer leniently", () => {
    expect(parseInfo({ closedDays: ["Monday", "tue", 6, "x"], closedDates: [{ from: "12-31", to: "1-1" }, { from: "13-01" }], hours: " 9–5 " }))
      .toEqual({ closedDays: [1, 2, 6], closedRanges: [{ from: "12-31", to: "01-01" }], hours: "9–5" });
    expect(parseInfo({ closedDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] }).closedDays).toEqual([]); // "closed every day" is nonsense
  });
  it("old saved trips still load (new fields get defaults)", () => {
    const [d] = parseDays([{ id: "d", city: "", hotel: "", notes: "", entries: [{ id: "e", kind: "activity", items: [{ id: "i", text: "X", cost: 5 }] }] }]);
    const item = (d.entries[0] as { items: ReturnType<typeof newItem>[] }).items[0];
    expect(item).toMatchObject({ cost: 5, costEstimate: false, closedDays: [], infoChecked: false });
    expect(parseExtras({ currency: "$" }).travellers).toBe(1);
  });
});

describe("applying a lookup to a row", () => {
  const r = { found: true as const, amount: 500, currency: "JPY", note: "", sources: [{ title: "", url: "https://x.example" }], info: { closedDays: [1], closedRanges: [], hours: "9–5" } };
  it("fills the price only when there isn't one (or it was an estimate), and always the opening info", () => {
    expect(patchFor({ ...newItem("A") }, r)).toMatchObject({ cost: 500, costEstimate: false, closedDays: [1], infoChecked: true });
    expect(patchFor({ ...newItem("A"), cost: 400 }, r).cost).toBeUndefined(); // your own price stays
    expect(patchFor({ ...newItem("A"), cost: 400, costEstimate: true }, r).cost).toBe(500); // a real price replaces an estimate
    expect(patchFor({ ...newItem("A"), cost: 400, costEstimate: true }, { ...r, estimate: true }).cost).toBeUndefined();
  });
  it("skips rows that aren't places", () => {
    expect(["Lunch", "Check in", "Shopping at Nishiki", "Train to Osaka"].every((t) => NOT_A_PLACE.test(t))).toBe(true);
    expect(["Nijo Castle", "Kiyomizu-dera", "Arashiyama Bamboo Grove"].some((t) => NOT_A_PLACE.test(t))).toBe(false);
  });
});

describe("Wikivoyage listings", () => {
  const wikitext = `
== See ==
* {{see
| name=Nijō Castle (二条城) | alt=Nijo-jo | url=http://example.org | hours=8:45AM–4PM; closed Tuesdays in Jan, Jul, Aug, Dec and 26 Dec–4 Jan
| price=¥1300 (incl. Ninomaru Palace) | lat= | long= | content=Built by [[Tokugawa Ieyasu|the first shogun]], with ''nightingale floors''. {{IATA|KIX}}
}}
* {{listing | type=see | name=Kyoto Imperial Palace | price=Free | hours=9AM-4PM}}
* {{do | name=Tea ceremony at [[Camellia]] | price=¥4000}}`;
  it("parses names, prices and hours, cleaning wiki markup", () => {
    const ls = parseListings(wikitext, "Kyoto/Central");
    expect(ls.map((l) => l.name)).toEqual(["Nijō Castle (二条城)", "Kyoto Imperial Palace", "Tea ceremony at Camellia"]);
    expect(ls[0]).toMatchObject({ alt: "Nijo-jo", price: "¥1300 (incl. Ninomaru Palace)", page: "Kyoto/Central" });
    expect(ls[0].hours).toContain("closed Tuesdays");
    expect(ls[0].content).toBe("Built by the first shogun, with nightingale floors.");
  });
  it("matches place names loosely", () => {
    expect(matchScore("Nijo Castle", "Nijō Castle (二条城)")).toBeGreaterThanOrEqual(0.6);
    expect(matchScore("Kinkaku-ji", "Kinkaku-ji (Golden Pavilion)")).toBeGreaterThanOrEqual(0.6);
    expect(matchScore("Nijo Castle", "Osaka Castle")).toBeLessThan(0.6);
  });
});

describe("checking places are in the right spot", async () => {
  const { outliers, parseMapsLink } = await import("@/lib/geo");
  it("flags a place far from the rest of the day", () => {
    const otsu = [
      { id: "ishiyama", lat: 34.9605, lng: 135.9055 }, { id: "omi-jingu", lat: 35.0282, lng: 135.8557 },
      { id: "canal", lat: 35.0028, lng: 135.8403 },
    ];
    expect([...outliers([...otsu, { id: "mii-dera", lat: 34.5701, lng: 135.5964 }])]).toEqual(["mii-dera"]); // landed near Osaka
    expect(outliers([...otsu, { id: "mii-dera", lat: 35.0136, lng: 135.8526 }]).size).toBe(0); // the real one, in Otsu
    expect(outliers(otsu.slice(0, 2)).size).toBe(0); // too few to judge
  });
  it("reads positions from Google Maps links", () => {
    expect(parseMapsLink("https://www.google.com/maps/place/Mii-dera/@35.0136,135.8526,17z/data=!3m1!4b1")).toEqual({ lat: 35.0136, lng: 135.8526 });
    expect(parseMapsLink("https://www.google.com/maps/place/X/data=!4m6!3m5!1s0x0:0x0!8m2!3d35.0137!4d135.8524")).toEqual({ lat: 35.0137, lng: 135.8524 });
    expect(parseMapsLink("35.0136, 135.8526")).toEqual({ lat: 35.0136, lng: 135.8526 });
    expect(parseMapsLink("https://maps.app.goo.gl/abc")).toBeNull();
  });
});
