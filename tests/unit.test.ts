import { describe, it, expect } from "vitest";
import { haversineMeters } from "@/lib/geo";
import { checkHours, type Period } from "@/lib/hours";
import { bayesianRating, rankPlace, DEFAULT_WEIGHTS } from "@/lib/ranking";
import { parseGoogleMapsUrl, parseCoordinates } from "@/lib/gmaps-url";
import { normaliseName, nameSimilarity } from "@/lib/normalise";
import { computeSchedule, validateDay, type SchedStop } from "@/lib/schedule";
import { optimiseDay } from "@/lib/optimise";
import { localToUtc, localParts } from "@/lib/time";

const weekdays9to5: Period[] = [1, 2, 3, 4, 5].map((d) => ({ open: { day: d, hour: 9 }, close: { day: d, hour: 17 } }));

describe("geo", () => {
  it("haversine Singapore → Tokyo ≈ 5,300 km", () => {
    const d = haversineMeters({ lat: 1.3521, lng: 103.8198 }, { lat: 35.6762, lng: 139.6503 }) / 1000;
    expect(d).toBeGreaterThan(5200); expect(d).toBeLessThan(5400);
  });
});

describe("opening hours", () => {
  it("open inside window, closed outside, closed weekend", () => {
    expect(checkHours(weekdays9to5, 2, 600, 700)).toMatchObject({ known: true, open: true });
    expect(checkHours(weekdays9to5, 2, 480, 540)).toMatchObject({ known: true, open: false, fullyClosedThatDay: false });
    expect(checkHours(weekdays9to5, 0, 600, 660)).toMatchObject({ known: true, open: false, fullyClosedThatDay: true });
  });
  it("overnight closing carries into next day", () => {
    const bar: Period[] = [{ open: { day: 5, hour: 20 }, close: { day: 6, hour: 2 } }];
    expect(checkHours(bar, 6, 30, 90)).toMatchObject({ open: true });
    expect(checkHours(bar, 5, 21 * 60, 23 * 60)).toMatchObject({ open: true });
    expect(checkHours(bar, 6, 3 * 60, 4 * 60)).toMatchObject({ open: false });
  });
  it("24/7 and unknown", () => {
    expect(checkHours([{ open: { day: 0, hour: 0 } }], 3, 0, 1000)).toMatchObject({ open: true });
    expect(checkHours(null, 1, 0, 1)).toEqual({ known: false });
  });
});

describe("ranking", () => {
  it("Bayesian adjustment pulls small samples toward the mean", () => {
    expect(bayesianRating(5, 2)).toBeLessThan(4.3);
    expect(bayesianRating(4.6, 5000)).toBeGreaterThan(4.55);
  });
  const origin = { lat: 1.3, lng: 103.8 };
  const ctx = { origin, radiusMeters: 5000 };
  it("a 5.0★ place with 3 reviews ranks below 4.6★ with 3000 reviews", () => {
    const a = rankPlace({ rating: 5, reviewCount: 3, location: origin }, ctx);
    const b = rankPlace({ rating: 4.6, reviewCount: 3000, location: origin }, ctx);
    expect(b.score).toBeGreaterThan(a.score);
  });
  it("missing metrics are omitted (null), never invented as zero", () => {
    const r = rankPlace({ location: origin }, ctx);
    const rating = r.factors.find((f) => f.key === "rating")!;
    expect(rating.value).toBeNull();
    expect(r.factors.filter((f) => f.value != null).map((f) => f.key)).toEqual(["distance"]);
    expect(r.score).toBe(100); // only available factor (distance at 0 m) — weights renormalised
  });
  it("rejected places are excluded; weights are adjustable", () => {
    expect(rankPlace({ location: origin, statuses: ["REJECTED"] }, ctx).excluded).toBe("rejected");
    const near = { rating: 4, reviewCount: 100, location: origin };
    const far = { rating: 4, reviewCount: 100, location: { lat: 1.33, lng: 103.8 } };
    const w = { ...DEFAULT_WEIGHTS, distance: 80 };
    expect(rankPlace(near, ctx, w).score - rankPlace(far, ctx, w).score).toBeGreaterThan(rankPlace(near, ctx).score - rankPlace(far, ctx).score);
  });
  it("factor contributions sum to the score", () => {
    const r = rankPlace({ rating: 4.4, reviewCount: 800, priceLevel: 2, openNow: true, location: origin }, ctx);
    expect(Math.round(r.factors.reduce((s, f) => s + f.contribution, 0) * 10) / 10).toBe(r.score);
  });
});

describe("google maps url parsing", () => {
  it("place URL with pin + viewport", () => {
    const r = parseGoogleMapsUrl("https://www.google.com/maps/place/Gardens+by+the+Bay/@1.2816,103.8636,17z/data=!3m1!4b1!4m6!3m5!1s0x31da1903c7cc2d2f:0x1!8m2!3d1.2815683!4d103.8636132")!;
    expect(r.name).toBe("Gardens by the Bay"); expect(r.lat).toBeCloseTo(1.2815683); expect(r.lng).toBeCloseTo(103.8636132);
  });
  it("query_place_id and q=lat,lng", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/search/?api=1&query=Foo&query_place_id=ChIJabc")!.placeId).toBe("ChIJabc");
    expect(parseGoogleMapsUrl("https://maps.google.com/?q=35.6586,139.7454")).toMatchObject({ lat: 35.6586, lng: 139.7454 });
  });
  it("short links need resolving; garbage rejected", () => {
    expect(parseGoogleMapsUrl("https://maps.app.goo.gl/abc123")).toEqual({ needsResolve: true });
    expect(parseGoogleMapsUrl("https://evil.example/maps/place/x/@1,2,3z")).toBeNull();
    expect(parseGoogleMapsUrl("nope")).toBeNull();
  });
  it("coordinates", () => {
    expect(parseCoordinates("1.35, 103.82")).toEqual({ lat: 1.35, lng: 103.82 });
    expect(parseCoordinates("95, 10")).toBeNull();
  });
});

describe("name normalisation", () => {
  it("handles case, accents, punctuation", () => {
    expect(normaliseName("The Café  Zürich!")).toBe("zurich");
    expect(nameSimilarity("Tsukiji Outer Market", "tsukiji outer market ")).toBe(1);
    expect(nameSimilarity("Senso-ji Temple", "Sensoji Temple")).toBeLessThan(1);
  });
});

describe("time zones", () => {
  it("local → UTC respects destination timezone", () => {
    expect(localToUtc("2026-03-10", 9 * 60, "Asia/Tokyo").toISOString()).toBe("2026-03-10T00:00:00.000Z");
    expect(localToUtc("2026-03-10", 25 * 60, "Asia/Tokyo").toISOString()).toBe("2026-03-10T16:00:00.000Z");
    expect(localParts(new Date("2026-03-10T00:00:00Z"), "Asia/Tokyo")).toMatchObject({ date: "2026-03-10", minutes: 540 });
  });
});

const mk = (id: string, lat: number, lng: number, extra: Partial<SchedStop> = {}): SchedStop => ({
  id, kind: "PLACE", place: { name: id, lat, lng, hours: null }, arriveMin: null, durationMin: 60, travelMode: "WALK",
  confirmed: false, priority: 3, ...extra,
});
const ctx = { dow: 2, dayStartMin: 480, dayEndMin: 1260, mode: "MAX_COVERAGE" as const };

describe("scheduling + validation", () => {
  it("flows times from travel legs", () => {
    const s = computeSchedule([mk("a", 1.28, 103.85), mk("b", 1.285, 103.855)], 480);
    expect(s[0].arrive).toBe(480); expect(s[1].arrive).toBeGreaterThan(s[0].depart);
  });
  it("detects overlap of pinned stops and insufficient transfer", () => {
    const s = computeSchedule([mk("a", 1.28, 103.85, { confirmed: true, arriveMin: 600, durationMin: 120 }), mk("b", 1.29, 103.86, { confirmed: true, arriveMin: 660 })], 480);
    expect(validateDay(s, ctx).some((i) => i.code === "OVERLAP" && i.severity === "critical")).toBe(true);
    const t = computeSchedule([mk("a", 1.28, 103.85, { confirmed: true, arriveMin: 600, durationMin: 60 }), mk("b", 1.35, 103.95, { confirmed: true, arriveMin: 665 })], 480);
    expect(validateDay(t, ctx).some((i) => i.code === "INSUFFICIENT_TRANSFER")).toBe(true);
  });
  it("warns when scheduled outside opening hours, critical when closed all day, respects overrides", () => {
    const closed = mk("museum", 1.3, 103.8, { arriveMin: 480, place: { name: "museum", lat: 1.3, lng: 103.8, hours: weekdays9to5 } });
    let issues = validateDay(computeSchedule([closed], 480), ctx);
    expect(issues.find((i) => i.code === "OUTSIDE_HOURS")?.severity).toBe("warning");
    issues = validateDay(computeSchedule([closed], 480), { ...ctx, dow: 0 });
    expect(issues.find((i) => i.code === "CLOSED")?.severity).toBe("critical");
    const ov = validateDay(computeSchedule([{ ...closed, overrides: ["OUTSIDE_HOURS"] }], 480), ctx);
    expect(ov.find((i) => i.code === "OUTSIDE_HOURS")?.overridden).toBe(true);
  });
  it("flags excessive travel, booking and past-midnight", () => {
    const far = computeSchedule([mk("a", 1.3, 103.8), mk("b", 1.3, 105.3, { travelMode: "WALK", bookingRequired: true })], 480);
    const codes = validateDay(far, ctx).map((i) => i.code);
    expect(codes).toContain("EXCESSIVE_TRAVEL"); expect(codes).toContain("BOOKING_MISSING");
    const late = computeSchedule([mk("a", 1.3, 103.8, { arriveMin: 1400, confirmed: true, durationMin: 120 })], 480);
    expect(validateDay(late, ctx).map((i) => i.code)).toContain("PAST_MIDNIGHT");
  });
});

describe("optimiser", () => {
  it("reduces travel by reordering zig-zag stops, leaves pinned stop untouched, reports changes", () => {
    const stops = [
      mk("A", 1.30, 103.80), mk("C", 1.30, 103.90), mk("B", 1.30, 103.82),
      mk("pinned", 1.30, 103.95, { confirmed: true, arriveMin: 900 }), mk("D", 1.30, 103.97),
    ];
    const r = optimiseDay(stops, ctx);
    expect(r.after.travelMin).toBeLessThan(r.before.travelMin);
    expect(r.order[3]).toBe("pinned");
    expect(r.changed).toBe(true);
    expect(r.changes.length).toBeGreaterThan(0);
    expect(r.method).toBe("exhaustive");
  });
  it("does nothing with fewer than two free stops and never mutates input", () => {
    const stops = [mk("A", 1, 1), mk("B", 1, 1.1, { confirmed: true, arriveMin: 700 })];
    const copy = JSON.stringify(stops);
    expect(optimiseDay(stops, ctx).changed).toBe(false);
    expect(JSON.stringify(stops)).toBe(copy);
  });
  it("uses heuristic path for large days", () => {
    const stops = Array.from({ length: 10 }, (_, i) => mk("s" + i, 1.3, 103.8 + ((i * 7) % 10) * 0.01));
    expect(optimiseDay(stops, ctx).method).toBe("nn+2opt");
  });
});
