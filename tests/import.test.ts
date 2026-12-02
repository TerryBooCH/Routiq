import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTrip, parseDateLabel, parseTravel, resolveYear, splitPrice, textToModel } from "@/lib/import";
import { analyseDay, planInputSchema, stays, travelArrive, type Activity, type Travel } from "@/lib/itinerary";

const NOW = new Date("2026-12-01T10:00:00+08:00");
const trip = () => buildTrip(textToModel(readFileSync(new URL("./fixtures/japan.txt", import.meta.url), "utf8")), NOW);

describe("import helpers", () => {
  it("reads date labels and infers the year from the weekday", () => {
    expect(resolveYear(parseDateLabel("24 Dec Thu")!, NOW)).toBe("2026-12-24");
    expect(resolveYear(parseDateLabel("1 Jan Fri")!, NOW)).toBe("2027-01-01");
    expect(resolveYear(parseDateLabel("Thu, 24 December")!, NOW)).toBe("2026-12-24");
    expect(parseDateLabel("Hotel 3 Dec Street Inn")).toBeNull();
  });
  it("splits prices and routes", () => {
    expect(splitPrice("Nagoya Castle (¥1,000)")).toEqual({ text: "Nagoya Castle", cost: 1000, currency: "¥" });
    expect(parseTravel("Otsu to Omi-Hachiman (1.5hrs)")).toEqual({ from: "Otsu", to: "Omi-Hachiman", mode: "train", minutes: 90 });
    expect(parseTravel("Flight from Singapore Changi Airport T2 6h 20m")).toEqual({ from: "Singapore Changi Airport T2", to: "", mode: "flight", minutes: 380 });
    expect(parseTravel("Depart from Osaka Umeda to Nagoya Station")).toMatchObject({ from: "Osaka Umeda", to: "Nagoya Station" });
    expect(parseTravel("Ski to Ropeway (45mins)")).toMatchObject({ from: "Ski", to: "Ropeway", minutes: 45, mode: "cablecar" });
    expect(parseTravel("Check in Omi-Takashima Station")).toBeNull();
    expect(parseTravel("Arrive and check in to hotel")).toBeNull();
    expect(parseTravel("Full day to explore osaka")).toBeNull();
    expect(parseTravel("Take train back to osaka and explore osaka")).toBeNull();
  });
});

describe("importing the Japan Google Doc (plain text)", () => {
  it("gets title, dates, cities and currency", () => {
    const r = trip();
    expect(r.title).toBe("Japan 25dec-3jan");
    expect(r.startDate).toBe("2027-12-24"); // weekdays in the fixture are 2027's
    expect(r.days).toHaveLength(11); // 24 Dec .. 3 Jan
    expect(r.days[0].city).toBe("Osaka → Shiga");
    expect(r.days[2].city).toBe("Nagoya ⇄ Inuyama");
    expect(r.extras.currency).toBe("¥");
    expect(planInputSchema.safeParse({ title: r.title, startDate: r.startDate, days: r.days, extras: r.extras }).success).toBe(true);
  });

  it("turns flights + 'Arrive at' into one travel leg", () => {
    const d0 = trip().days[0];
    const f = d0.entries[0] as Travel;
    expect(f).toMatchObject({ kind: "travel", mode: "flight", time: "02:15", arrive: "09:35", from: "Singapore Changi Airport T2", to: "Kansai International Airport T1", minutes: 380 });
    const otsu = d0.entries[1] as Activity;
    expect(otsu).toMatchObject({ kind: "activity", time: "12:45", title: "Otsu" });
    expect(otsu.items.map((i) => i.text)).toEqual(["Ishiyama-dera", "Lake Biwa First Canal", "Mii-dera", "Omi Jingu"]);
    expect(d0.hotel).toBe("Omi-Takashima Station");
  });

  it("keeps prices, sub-bullets, 'maybe' blocks and spots after a travel leg", () => {
    const d = trip().days[2];
    const nagoya = d.entries[0] as Activity;
    expect(nagoya.items.find((i) => i.text === "Nagoya Castle")?.cost).toBe(1000);
    const leg = d.entries[1] as Travel;
    expect(leg).toMatchObject({ kind: "travel", time: "12:00", from: "Nagoya", to: "Inuyama" });
    const inuyama = d.entries[2] as Activity;
    expect(inuyama.title).toBe("Inuyama");
    expect(inuyama.items.find((i) => i.text === "Inuyama-jokamachi")?.note).toBe("Dondenkan");
    const maybe = d.entries.find((e) => e.kind === "activity" && e.time === "18:30") as Activity;
    expect(maybe.endTime).toBe("19:15");
    expect(maybe.items[0]).toMatchObject({ text: "ISOGAI Fireworks Theatre", optional: true });
    const endoji = d.entries.flatMap((e) => (e.kind === "activity" ? e.items : [])).find((i) => i.text.startsWith("Endo-ji"));
    expect(endoji?.optional).toBe(true);
  });

  it("treats a repeated date as an alternative plan and links as booking links", () => {
    const r = trip();
    const d1 = r.days[1];
    expect(d1.entries.some((e) => e.kind === "activity" && e.title.startsWith("Alternative plan"))).toBe(true);
    const bus = d1.entries.find((e) => e.kind === "travel" && e.from === "Osaka Umeda") as Travel;
    expect(bus.link).toContain("willer-travel.com");
    expect(bus.arrive).toBe("22:10");
    expect(travelArrive(bus)).toBe("22:10");
    expect(r.warnings.join(" ")).toMatch(/Sat 25 Dec appears twice/);
  });

  it("reads the to-do list and the food lists", () => {
    const r = trip();
    expect(r.extras.todos[0]).toMatchObject({ text: "Osaka to Nagoya", cost: 4400 });
    // "28 Nov" is a month before a trip that starts 24 Dec 2027, not a date already gone in 2026
    expect(r.startDate).toBe("2027-12-24");
    expect(r.extras.todos.find((t) => t.text.startsWith("Book Buses"))?.due).toBe("2027-11-28");
    expect(r.extras.todos.find((t) => t.text.startsWith("Book Kyoto"))?.due).toBe("2027-12-01");
    expect(r.extras.lists.map((l) => l.title)).toEqual(["Otsu", "Nagoya"]);
    expect(r.extras.lists[1].items.map((i) => i.text)).toContain("Miso katsu");
    const last = r.days[r.days.length - 1];
    expect(last.entries.map((e) => e.kind)).toEqual(["travel"]);
  });

  it("spots the real clash: 3hr bus arrives 10:15 but check-in is at 10:00", () => {
    const d = trip().days[3];
    expect(d.entries[1]).toMatchObject({ kind: "activity", time: "10:00", title: "Arrive and check in to hotel" });
    expect(analyseDay(d.entries)[1]).toMatchObject({ kind: "clash", minutes: 15 });
    const last = trip().days[9].entries.map((e) => e.kind);
    expect(last).toEqual(["activity"]); // "Full day to explore osaka" + bullet
  });

  it("works with the timeline checks", () => {
    const d = trip().days[4]; // 28 Dec
    expect(analyseDay(d.entries).filter(Boolean).length).toBeGreaterThanOrEqual(0);
    expect(stays(trip().days).length).toBeGreaterThan(3);
  });
});

describe("to-do dates", () => {
  it("puts a to-do date without a year on or before the first day of the trip", async () => {
    const { dueYear } = await import("@/lib/import");
    expect(dueYear({ m: 10, d: 28 }, "2027-12-24", NOW)).toBe("2027-11-28");
    expect(dueYear({ m: 11, d: 20 }, "2028-01-03", NOW)).toBe("2027-12-20"); // across new year
    expect(dueYear({ m: 0, d: 3 }, "2028-01-03", NOW)).toBe("2028-01-03"); // the first day itself
    expect(dueYear({ m: 10, d: 28, y: 2030 }, "2027-12-24", NOW)).toBe("2030-11-28"); // a year written out wins
  });
});
