import { describe, expect, it } from "vitest";
import {
  dayDate, entryEnd, parseTime, entryLine, fmtDay, fmtDuration, lastPlace, newActivity, newTravel, nextStart, parseDays, planInputSchema,
  sortByTime, toHtmlTable, toPlainText, type Day,
} from "@/lib/itinerary";

const day = (): Day => ({
  id: "d1", city: "Tokyo", hotel: "Hotel Gracery <Shinjuku>", notes: "",
  entries: [
    { ...newActivity("09:00"), id: "a", endTime: "11:00", title: "Senso-ji" },
    { ...newTravel("11:00", "Asakusa"), id: "t", to: "Ueno", mode: "train", minutes: 15 },
    { ...newActivity("11:15"), id: "b", title: "Ueno Park", notes: "Museum\ncafe" },
  ],
});

describe("itinerary helpers", () => {
  it("derives day dates from the trip's first day (UTC, crosses month/year)", () => {
    expect(fmtDay(dayDate("2026-12-31", 0))).toBe("Thu, 31 Dec 2026");
    expect(fmtDay(dayDate("2026-12-31", 1))).toBe("Fri, 1 Jan 2027");
    expect(dayDate(null, 3)).toBeNull();
  });

  it("computes travel arrival and suggests the next start time / place", () => {
    const d = day();
    expect(entryEnd(d.entries[1])).toBe("11:15");
    expect(nextStart(d.entries[0])).toBe("11:00");
    expect(nextStart(d.entries[1])).toBe("11:15");
    expect(nextStart(d.entries[2])).toBe("11:15"); // no end time → falls back to start
    expect(lastPlace(d.entries[1])).toBe("Ueno");
    expect(entryEnd({ ...newTravel("23:30"), minutes: 45 })).toBe("00:15");
  });

  it("sorts by time but keeps untimed rows after their predecessor", () => {
    const a = { ...newActivity("14:00"), id: "a" };
    const b = { ...newActivity(""), id: "b" };
    const c = { ...newActivity("09:00"), id: "c" };
    expect(sortByTime([a, b, c]).map((e) => e.id)).toEqual(["c", "a", "b"]);
  });

  it("parses loosely typed times", () => {
    expect(["9", "930", "9:30", "09.30", "2pm", "2:15 pm", "1430", "12am", "12pm", "", "25:00", "13pm", "abc"].map(parseTime))
      .toEqual(["09:00", "09:30", "09:30", "09:30", "14:00", "14:15", "14:30", "00:00", "12:00", "", null, null, null]);
  });

  it("formats durations and lines", () => {
    expect(fmtDuration(45)).toBe("45 min");
    expect(fmtDuration(90)).toBe("1 h 30 min");
    expect(fmtDuration(120)).toBe("2 h");
    const d = day();
    expect(entryLine(d.entries[0])).toBe("09:00–11:00  Senso-ji");
    expect(entryLine(d.entries[1])).toBe("11:00  🚆 Train · Asakusa → Ueno · 15 min");
  });

  it("exports a 2-column HTML table with escaped text", () => {
    const html = toHtmlTable("Japan & Korea", "2026-12-20", [day()]);
    expect(html).toContain("<table");
    expect((html.match(/<td/g) || []).length).toBe(2);
    expect(html).toContain("Japan &amp; Korea");
    expect(html).toContain("Hotel Gracery &lt;Shinjuku&gt;");
    expect(html).toContain("Museum<br>cafe");
    expect(html).toContain("Sun, 20 Dec 2026");
    expect(toPlainText("Japan", null, [day()])).toContain("Day 1 — Tokyo");
  });

  it("validates input and tolerates bad stored data", () => {
    expect(planInputSchema.safeParse({ title: "x", startDate: null, days: [day()] }).success).toBe(true);
    expect(planInputSchema.safeParse({ title: "x", startDate: null, days: [{ ...day(), entries: [{ ...newActivity("25:00") }] }] }).success).toBe(false);
    expect(planInputSchema.safeParse({ title: " ", startDate: null, days: [] }).success).toBe(false);
    expect(parseDays("garbage")).toEqual([]);
    expect(parseDays([{ id: "x" }])).toEqual([{ id: "x", city: "", hotel: "", notes: "", entries: [] }]);
  });
});
