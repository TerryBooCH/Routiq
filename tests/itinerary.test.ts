import { describe, expect, it } from "vitest";
import {
  analyseDay, baseCity, costs, dayDate, entryEnd, fmtDay, fmtDuration, fmtTime, lastPlace, mapsDayRoute, mapsDirections, newActivity, newItem, newTravel,
  nextStart, parseDays, parseDuration, parseMoney, parseTime, planInputSchema, sortByTime, stays, isLastDay, needsBooking, liftFlights, parseExtras, type Travel, toHtmlTable, toPlainText, travelArrive, travelMinutes, type Day,
} from "@/lib/itinerary";

const day = (): Day => ({
  id: "d1", city: "Tokyo", hotel: "Hotel Gracery <Shinjuku>", notes: "",
  entries: [
    { ...newActivity("09:00", "Asakusa"), id: "a", endTime: "11:00", items: [{ ...newItem("Senso-ji"), cost: 0 }, { ...newItem("Nakamise"), note: "snacks" }] },
    { ...newTravel("11:00", "Asakusa"), id: "t", to: "Ueno", mode: "subway", minutes: 15, cost: 200 },
    { ...newActivity("11:15", "Ueno Park"), id: "b", items: [{ ...newItem("Tokyo National Museum"), cost: 1000 }, { ...newItem("Zoo"), optional: true, cost: 600 }] },
  ],
});

describe("time & money parsing", () => {
  it("parses loosely typed times and formats 12h/24h", () => {
    expect(["9", "930", "9:30", "09.30", "2pm", "2:15 pm", "1430", "12am", "12pm", "", "25:00", "13pm", "abc"].map(parseTime))
      .toEqual(["09:00", "09:30", "09:30", "09:30", "14:00", "14:15", "14:30", "00:00", "12:00", "", null, null, null]);
    expect(fmtTime("14:05", "12h")).toBe("2:05pm");
    expect(fmtTime("00:30", "12h")).toBe("12:30am");
    expect(fmtTime("14:05", "24h")).toBe("14:05");
  });
  it("parses durations the way people write them", () => {
    expect(["45", "45m", "1.5h", "1.5hrs", "1h30", "1h 30m", "6h 20m", "2 hrs", "1:30", "", "abc"].map(parseDuration))
      .toEqual([45, 45, 90, 90, 90, 90, 380, 120, 90, null, undefined]);
    expect(fmtDuration(45)).toBe("45 min");
    expect(fmtDuration(90)).toBe("1h 30m");
    expect(fmtDuration(120)).toBe("2h");
  });
  it("parses money", () => {
    expect(parseMoney("¥1,000")).toBe(1000);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("free")).toBeUndefined();
  });
});

describe("travel legs", () => {
  it("works out arrival from duration, or duration from arrival", () => {
    expect(travelArrive({ ...newTravel("23:30"), minutes: 45 })).toBe("00:15");
    const flight = { ...newTravel("02:15"), arrive: "09:35", minutes: 380 }; // 6h20 flight + 1h time zone
    expect(travelArrive(flight)).toBe("09:35");
    expect(travelMinutes({ ...newTravel("22:00"), arrive: "01:30" })).toBe(210);
  });
  it("suggests the next start time and place", () => {
    const d = day();
    expect(nextStart(d.entries[0])).toBe("11:00");
    expect(nextStart(d.entries[1])).toBe("11:15");
    expect(lastPlace(d.entries[0])).toBe("Nakamise");
    expect(lastPlace(d.entries[1])).toBe("Ueno");
    expect(entryEnd(d.entries[2])).toBe("");
  });
  it("flags clashes, tight changes and free time", () => {
    const e = [
      { ...newActivity("09:00"), endTime: "11:00" },
      { ...newTravel("10:50"), minutes: 30 },        // leaves before the activity ends → clash 10 min
      { ...newActivity("11:22") },                    // arrives 11:20, 2 min → tight
      { ...newTravel("11:22"), minutes: 10 },         // previous has no end → nothing
      { ...newActivity("13:00") },                    // arrive 11:32 → free 88 min
    ];
    expect(analyseDay(e)).toEqual([
      null,
      { kind: "clash", minutes: 10, at: "11:00" },
      { kind: "tight", minutes: 2, at: "11:20" },
      null,
      { kind: "free", minutes: 88, at: "11:32" },
    ]);
    // past midnight: 22:00 activity to 00:30, then 00:45 travel → fine (15 min)
    expect(analyseDay([{ ...newActivity("22:00"), endTime: "00:30" }, { ...newTravel("00:45"), minutes: 20 }])).toEqual([null, null]);
  });
  it("sorts by time, keeping after-midnight rows last", () => {
    const a = { ...newActivity("22:00"), id: "a" }, b = { ...newActivity("00:30"), id: "b" }, c = { ...newActivity("09:00"), id: "c" };
    expect(sortByTime([a, b]).map((x) => x.id)).toEqual(["a", "b"]);
    expect(sortByTime([c, a, b]).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
});

describe("days, stays, costs, links", () => {
  it("derives dates", () => {
    expect(fmtDay(dayDate("2026-12-31", 1), { weekday: "short", day: "numeric", month: "short", year: "numeric" })).toBe("Fri, 1 Jan 2027");
    expect(dayDate(null, 3)).toBeNull();
  });
  it("finds the base city and groups stays", () => {
    expect(baseCity("Osaka -> Shiga")).toBe("Shiga");
    expect(baseCity("Nagoya ⇄ Inuyama")).toBe("Nagoya");
    expect(baseCity("Kyoto")).toBe("Kyoto");
    const mk = (city: string, hotel = ""): Day => ({ id: city, city, hotel, notes: "", entries: [] });
    expect(stays([mk("Osaka → Nagoya", "H1"), mk("Nagoya ⇄ Inuyama", "H1"), mk("Nagoya → Takayama", "H2"), mk("Takayama", "H2")]))
      .toEqual([{ city: "Nagoya", hotel: "H1", from: 0, nights: 2 }, { city: "Takayama", hotel: "H2", from: 2, nights: 2 }]);
  });
  it("doesn't count a bed on the last day (flying home)", () => {
    const mk = (city: string, hotel = ""): Day => ({ id: city, city, hotel, notes: "", entries: [] });
    expect(stays([mk("Osaka", "H1"), mk("Osaka", "H1"), mk("Osaka → Home")])).toEqual([{ city: "Osaka", hotel: "H1", from: 0, nights: 2 }]);
    expect(stays([mk("Osaka")])).toEqual([{ city: "Osaka", hotel: "", from: 0, nights: 1 }]); // a one-day trip isn't a "last day"
    expect(isLastDay([mk("a"), mk("b")], 1)).toBe(true);
    expect(isLastDay([mk("a")], 0)).toBe(false);
  });
  it("knows which rides need booking", () => {
    const t = (mode: Travel["mode"], extra: Partial<Travel> = {}) => ({ ...newTravel("", "A", mode), ...extra });
    expect(needsBooking(t("flight"))).toBe(true);
    expect(needsBooking(t("shinkansen"))).toBe(true);
    expect(needsBooking(t("subway"))).toBe(false);
    expect(needsBooking(t("train"))).toBe(false);
    expect(needsBooking(t("walk"))).toBe(false);
    expect(needsBooking(t("bus", { needsBooking: false }))).toBe(false);   // local bus, tap in
    expect(needsBooking(t("train", { needsBooking: true }))).toBe(true);  // limited express seat
    expect(needsBooking(t("subway", { booked: true }))).toBe(true);
    expect(needsBooking(t("train", { bookBy: "2027-01-01" }))).toBe(true);
    // old saved data has no needsBooking field
    expect(parseDays([{ id: "d", city: "", hotel: "", notes: "", entries: [{ id: "x", kind: "travel", mode: "bus" }] }])[0].entries[0]).toMatchObject({ needsBooking: null, costSource: "" });
  });
  it("adds up costs (maybe-spots excluded)", () => {
    expect(costs([day()])).toEqual({ spots: 1000, transport: 200, total: 1000 }); // only places count now
  });
  it("builds Google Maps links", () => {
    expect(mapsDirections("Asakusa", "Ueno", "subway")).toBe("https://www.google.com/maps/dir/?api=1&origin=Asakusa&destination=Ueno&travelmode=transit");
    expect(mapsDirections("A", "B", "flight")).toBeNull();
    const r = mapsDayRoute(day())!;
    const q = new URL(r).searchParams;
    expect(q.get("origin")).toBe("Senso-ji, Tokyo");
    expect(q.get("waypoints")).toBe("Nakamise, Tokyo|Ueno");
    expect(r).not.toContain("Zoo");
  });
  it("exports a 2-column table like the Google Doc", () => {
    const html = toHtmlTable("Japan & Korea", "2026-12-20", [day()], "12h", "¥");
    expect((html.match(/<td/g) || []).length).toBe(2);
    expect(html).toContain("Japan &amp; Korea");
    expect(html).toContain("Hotel Gracery &lt;Shinjuku&gt;");
    expect(html).toContain("<b>9:00am – 11:00am:</b> Asakusa");
    expect(html).toContain("<li>Tokyo National Museum (¥1,000)</li>");
    expect(html).toContain("<li>(maybe) Zoo (¥600)</li>");
    expect(html).toContain("Nakamise<ul><li>snacks</li></ul>");
    expect(html).toContain("Sun 20 Dec");
    expect(toPlainText("Japan", null, [day()], "24h", "¥")).toContain("11:00: 🚇 Asakusa → Ueno  (15 min)  arrive 11:15");
  });
  it("moves flights out of the first and last day into their own list", () => {
    const fly = (time: string, from: string, to: string, minutes: number) => ({ ...newTravel(time, from, "flight"), to, minutes, service: "SQ 618" });
    const days: Day[] = [
      { id: "a", city: "Osaka", hotel: "H", notes: "", entries: [fly("02:15", "SIN", "KIX", 380), newActivity("12:00")] },
      { id: "b", city: "Kyoto", hotel: "H", notes: "", entries: [fly("08:00", "X", "Y", 60)] }, // middle day: left alone
      { id: "c", city: "Osaka", hotel: "", notes: "", entries: [fly("22:30", "KIX", "SIN", 405)] },
    ];
    const r = liftFlights(days, "2026-12-24");
    expect(r.days[0].entries).toHaveLength(1);
    expect(r.days[1].entries).toHaveLength(1);
    expect(r.days[2].entries).toHaveLength(0);
    expect(r.flights).toMatchObject([
      { leg: "out", from: "SIN", to: "KIX", number: "SQ 618", departDate: "2026-12-24", departTime: "02:15", arriveDate: "2026-12-24", arriveTime: "08:35" },
      { leg: "back", from: "KIX", to: "SIN", departDate: "2026-12-26", departTime: "22:30", arriveDate: "2026-12-27", arriveTime: "05:15" },
    ]);
    expect(toPlainText("T", null, [], "24h", "", r.flights)).toContain("Flight home");
    // a broken flight doesn't wipe the to-dos
    const x = parseExtras({ todos: [{ id: "t", text: "pack" }], flights: "nope" });
    expect(x.todos).toHaveLength(1);
  });
  it("validates input and upgrades old saved data", () => {
    expect(planInputSchema.safeParse({ title: "x", startDate: null, days: [day()] }).success).toBe(true);
    expect(planInputSchema.safeParse({ title: "x", startDate: null, days: [{ ...day(), entries: [{ ...newActivity("25:00") }] }] }).success).toBe(false);
    expect(planInputSchema.safeParse({ title: "x", startDate: null, days: [], extras: { todos: [{ id: "t", link: "javascript:alert(1)" }] } }).success).toBe(false);
    expect(parseDays("garbage")).toEqual([]);
    // v1 rows (no items / no new travel fields) still load
    const v1 = [{ id: "x", city: "Tokyo", entries: [{ id: "a", kind: "activity", time: "09:00", endTime: "", title: "Senso-ji", notes: "" }, { id: "t", kind: "travel", time: "", from: "A", to: "B", mode: "train", minutes: 5, notes: "" }, { id: "bad", kind: "nope" }] }];
    const d = parseDays(v1)[0];
    expect(d.entries).toHaveLength(2);
    expect(d.entries[0]).toMatchObject({ title: "Senso-ji", items: [] });
    expect(d.entries[1]).toMatchObject({ arrive: "", booked: false, cost: null });
  });
});
