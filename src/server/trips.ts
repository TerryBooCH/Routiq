import { Prisma, TravelMode, TripStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { COUNTRY_TZ_FALLBACK, estimateTravel, type Mode } from "@/lib/geo";
import { computeRoute, GeoError, geoEnabled } from "@/lib/osm";
import { addDays, dateOnly, daysBetweenInclusive, localParts, localToUtc, parseHM } from "@/lib/time";
import { computeSchedule, summarise, validateDay, type DayCtx, type Issue, type SchedStop, type Scheduled } from "@/lib/schedule";
import { upsertCountryCity } from "./taxonomy";

export const tripInput = z.object({
  name: z.string().trim().min(1).max(160),
  countryCode: z.string().length(2).nullish(), countryName: z.string().max(80).nullish(),
  cities: z.array(z.string().max(80)).max(30).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  travellers: z.number().int().min(1).max(50).optional(), budget: z.number().min(0).nullish(), currency: z.string().length(3).optional(),
  timezone: z.string().max(60).optional(), transportNotes: z.string().max(5000).nullish(), notes: z.string().max(10000).nullish(),
  status: z.nativeEnum(TripStatus).optional(), mode: z.enum(["MAX_COVERAGE", "BALANCED"]).optional(),
});
export type TripInput = z.infer<typeof tripInput>;

export function validTz(tz: string) { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }

export function effectiveStatus(status: TripStatus, start: string, end: string, today = new Date().toISOString().slice(0, 10)): TripStatus {
  if (status === "ARCHIVED" || status === "PLANNING") return status;
  if (today < start) return "UPCOMING";
  if (today > end) return "COMPLETED";
  return "ONGOING";
}

export async function createTrip(userId: string, i: TripInput, isDemo = false) {
  if (i.endDate < i.startDate) throw new HttpError(400, "End date must be on or after the start date");
  const n = daysBetweenInclusive(i.startDate, i.endDate);
  if (n > 120) throw new HttpError(400, "Trips are limited to 120 days");
  const { countryId } = await upsertCountryCity(userId, i.countryCode, i.countryName);
  const tz = i.timezone ?? (i.countryCode ? COUNTRY_TZ_FALLBACK[i.countryCode.toUpperCase()] : undefined) ?? "UTC";
  if (!validTz(tz)) throw new HttpError(400, `Unknown timezone: ${tz}`);
  const pref = await db.travelPreference.findUnique({ where: { userId } });
  return db.trip.create({
    data: {
      userId, name: i.name, countryId, cities: i.cities ?? [], startDate: new Date(i.startDate), endDate: new Date(i.endDate),
      travellers: i.travellers ?? 1, budget: i.budget ?? null, currency: i.currency ?? "SGD", timezone: tz,
      transportNotes: i.transportNotes ?? null, notes: i.notes ?? null, status: i.status ?? "PLANNING", mode: i.mode ?? pref?.mode ?? "MAX_COVERAGE", isDemo,
      days: { create: Array.from({ length: n }, (_, k) => ({ dayNo: k + 1, date: new Date(addDays(i.startDate, k)) })) },
    },
  });
}

/** Re-fits trip days to a new date range, preserving existing days (by number) and their stops. */
export async function resizeDays(tripId: string, start: string, end: string) {
  const n = daysBetweenInclusive(start, end);
  const days = await db.tripDay.findMany({ where: { tripId }, orderBy: { dayNo: "asc" } });
  await db.$transaction([
    ...days.filter((d) => d.dayNo > n).map((d) => db.tripDay.delete({ where: { id: d.id } })),
    ...days.filter((d) => d.dayNo <= n).map((d) => db.tripDay.update({ where: { id: d.id }, data: { date: new Date(addDays(start, d.dayNo - 1)) } })),
    db.tripDay.createMany({ data: Array.from({ length: n }, (_, k) => k + 1).filter((no) => !days.some((d) => d.dayNo === no)).map((no) => ({ tripId, dayNo: no, date: new Date(addDays(start, no - 1)) })) }),
  ]);
}

export async function ownTrip(userId: string, id: string) {
  const t = await db.trip.findFirst({ where: { id, userId } });
  if (!t) throw new HttpError(404, "Trip not found");
  return t;
}

type StopRow = Prisma.ItineraryStopGetPayload<{ include: { place: true } }>;

function toSched(s: StopRow, dayDate: string, tz: string): SchedStop {
  let arriveMin: number | null = null;
  if (s.arriveAt) {
    const lp = localParts(s.arriveAt, tz);
    arriveMin = Math.round((Date.parse(lp.date + "T00:00:00Z") - Date.parse(dayDate + "T00:00:00Z")) / 60000) + lp.minutes;
  }
  return {
    id: s.id, kind: s.kind as SchedStop["kind"], title: s.title,
    place: s.place ? { name: s.place.name, lat: s.place.lat, lng: s.place.lng, hours: s.place.gOpeningHours as never, estCost: s.place.estCost } : null,
    arriveMin, durationMin: s.durationMin, travelMode: s.travelMode as Mode, travelMin: s.travelMinFromPrev, travelMeters: s.travelMetersFromPrev, travelSource: s.travelSource,
    confirmed: s.confirmed, priority: s.priority, bookingRequired: s.bookingRequired, booking: s.booking, overrides: s.overrides,
  };
}

export async function loadDay(userId: string, tripId: string, dayId: string) {
  const trip = await ownTrip(userId, tripId);
  const day = await db.tripDay.findFirst({ where: { id: dayId, tripId }, include: { stops: { orderBy: { position: "asc" }, include: { place: true } } } });
  if (!day) throw new HttpError(404, "Day not found");
  return { trip, day };
}

export async function dayCtx(userId: string, tripMode: "MAX_COVERAGE" | "BALANCED", date: string, tz: string): Promise<DayCtx> {
  const pref = await db.travelPreference.findUnique({ where: { userId } });
  const dow = new Date(date + "T12:00:00Z").getUTCDay();
  return { dow, dayStartMin: parseHM(pref?.dayStart ?? "08:00"), dayEndMin: parseHM(pref?.dayEnd ?? "21:00"), mode: tripMode };
}

/** Fetch (or estimate) the leg between two places. Never throws: falls back to a labelled estimate. */
export async function legFor(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: Mode, departAt?: Date, offline = false) {
  if (geoEnabled() && !offline) {
    try {
      const r = await computeRoute(from, to, mode, departAt);
      return { minutes: Math.max(1, Math.round(r.seconds / 60)), meters: r.meters, source: "osm-routing" as const, note: undefined as string | undefined };
    } catch (e) {
      const e2 = estimateTravel(from, to, mode);
      return { minutes: e2.minutes, meters: e2.meters, source: e2.source, note: e instanceof GeoError ? e.message : "Routing failed" };
    }
  }
  const e2 = estimateTravel(from, to, mode);
  return { minutes: e2.minutes, meters: e2.meters, source: e2.source, note: undefined };
}

/**
 * Recomputes missing/stale travel legs for the day and persists the deterministic schedule.
 * Pinned (confirmed) stops keep their arrival times; others are flowed from the previous departure.
 */
export async function refreshDay(userId: string, tripId: string, dayId: string, opts: { forceLegs?: string[]; offline?: boolean } = {}) {
  const { trip, day } = await loadDay(userId, tripId, dayId);
  const date = dateOnly(day.date);
  const ctx = await dayCtx(userId, trip.mode, date, trip.timezone);
  const notes: string[] = [];
  const stops = day.stops;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i]; const prev = i ? stops[i - 1] : null;
    if (!prev) { if (s.travelMinFromPrev != null || s.legFromStopId) { await db.itineraryStop.update({ where: { id: s.id }, data: { travelMinFromPrev: null, travelMetersFromPrev: null, travelSource: null, legFromStopId: null, legMode: null } }); s.travelMinFromPrev = null; s.travelMetersFromPrev = null; s.travelSource = null; } continue; }
    if (!prev.place || !s.place) continue;
    const stale = s.legFromStopId !== prev.id || s.legMode !== s.travelMode || opts.forceLegs?.includes(s.id) || s.travelMinFromPrev == null;
    if (!stale || (s.travelSource === "manual" && s.legFromStopId === prev.id && !opts.forceLegs?.includes(s.id))) continue;
    const dep = s.arriveAt ?? localToUtc(date, ctx.dayStartMin, trip.timezone);
    const leg = await legFor(prev.place, s.place, s.travelMode as Mode, dep, opts.offline);
    if (leg.note) notes.push(leg.note);
    const upd = await db.itineraryStop.update({ where: { id: s.id }, data: { travelMinFromPrev: leg.minutes, travelMetersFromPrev: leg.meters, travelSource: leg.source, legFromStopId: prev.id, legMode: s.travelMode } });
    Object.assign(s, upd);
  }
  const sched = computeSchedule(stops.map((s) => toSched(s, date, trip.timezone)), ctx.dayStartMin, 0);
  await db.$transaction(sched.map((s, i) => db.itineraryStop.update({ where: { id: s.id }, data: { arriveAt: localToUtc(date, s.arrive, trip.timezone), position: i } })));
  return { notes: [...new Set(notes)] };
}

export type DayView = Awaited<ReturnType<typeof buildDayView>>;

export async function buildDayView(userId: string, tripId: string, dayId: string) {
  const { trip, day } = await loadDay(userId, tripId, dayId);
  const date = dateOnly(day.date);
  const ctx = await dayCtx(userId, trip.mode, date, trip.timezone);
  const sched = computeSchedule(day.stops.map((s) => toSched(s, date, trip.timezone)), ctx.dayStartMin);
  const issues = validateDay(sched, ctx);
  const byId = new Map(day.stops.map((s) => [s.id, s]));
  const expenses = await db.travelExpense.findMany({ where: { tripId, stopId: { in: day.stops.map((s) => s.id) } }, select: { stopId: true, amountHome: true } });
  return {
    id: day.id, date, dayNo: day.dayNo, notes: day.notes, city: day.city, hotel: day.hotel, summary: summarise(sched), ctx,
    issues, counts: { critical: issues.filter((i) => !i.overridden && i.severity === "critical").length, warning: issues.filter((i) => !i.overridden && i.severity === "warning").length, suggestion: issues.filter((i) => !i.overridden && i.severity === "suggestion").length },
    stops: sched.map((s) => {
      const r = byId.get(s.id)!;
      return {
        id: s.id, kind: s.kind, title: s.title, position: r.position, arriveMin: s.arrive, departMin: s.depart, durationMin: s.durationMin, travelMode: s.travelMode,
        legMin: s.legMin, legMeters: s.legMeters, legSource: s.legSource, waitMin: s.waitMin, confirmed: s.confirmed, priority: s.priority, notes: r.notes,
        booking: r.booking, bookingRequired: r.bookingRequired, overrides: r.overrides,
        spent: expenses.filter((e) => e.stopId === s.id).reduce((a, e) => a + e.amountHome, 0),
        place: r.place ? { id: r.place.id, name: r.place.name, lat: r.place.lat, lng: r.place.lng, address: r.place.address, googlePlaceId: r.place.googlePlaceId, gRating: r.place.gRating, gReviewCount: r.place.gReviewCount, estCost: r.place.estCost, hasHours: !!r.place.gOpeningHours } : null,
      };
    }),
  };
}

export async function buildTripView(userId: string, id: string) {
  const trip = await db.trip.findFirst({ where: { id, userId }, include: { country: true, days: { orderBy: { dayNo: "asc" }, select: { id: true } }, accommodations: true, flights: true, transports: true } });
  if (!trip) throw new HttpError(404, "Trip not found");
  const days = [];
  for (const d of trip.days) days.push(await buildDayView(userId, id, d.id));
  const exp = await db.travelExpense.aggregate({ where: { tripId: id }, _sum: { amountHome: true } });
  const savedCount = await db.itineraryStop.findMany({ where: { day: { tripId: id }, placeId: { not: null } }, select: { placeId: true } });
  const start = dateOnly(trip.startDate), end = dateOnly(trip.endDate);
  return {
    id: trip.id, name: trip.name, country: trip.country ? { code: trip.country.code, name: trip.country.name } : null, cities: trip.cities,
    startDate: start, endDate: end, nights: Math.max(0, daysBetweenInclusive(start, end) - 1), dayCount: days.length, travellers: trip.travellers,
    budget: trip.budget, currency: trip.currency, timezone: trip.timezone, mode: trip.mode, status: effectiveStatus(trip.status, start, end), storedStatus: trip.status,
    transportNotes: trip.transportNotes, notes: trip.notes, cover: trip.coverImage ? `/api/files/${trip.coverImage}` : null, isDemo: trip.isDemo,
    totals: {
      estimatedSpend: days.reduce((s, d) => s + d.summary.estCost, 0), actualSpend: exp._sum.amountHome ?? 0,
      plannedStops: days.reduce((s, d) => s + d.stops.length, 0), savedLocations: new Set(savedCount.map((x) => x.placeId)).size,
      critical: days.reduce((s, d) => s + d.counts.critical, 0), warnings: days.reduce((s, d) => s + d.counts.warning, 0),
    },
    accommodations: trip.accommodations, flights: trip.flights, transports: trip.transports, days,
  };
}

export async function addStop(userId: string, tripId: string, dayId: string, i: {
  placeId?: string | null; kind?: "PLACE" | "MEAL" | "FREE"; title?: string | null; durationMin?: number; travelMode?: TravelMode; priority?: number;
  arriveMin?: number | null; notes?: string | null; position?: number; bookingRequired?: boolean; booking?: string | null;
}, opts: { offline?: boolean } = {}) {
  const { trip, day } = await loadDay(userId, tripId, dayId);
  const kind = i.kind ?? (i.placeId ? "PLACE" : "FREE");
  let place = null;
  if (kind === "PLACE") {
    if (!i.placeId) throw new HttpError(400, "placeId required for a place stop");
    place = await db.place.findFirst({ where: { id: i.placeId, userId } });
    if (!place) throw new HttpError(404, "Place not found");
  }
  const count = day.stops.length;
  const pos = Math.max(0, Math.min(i.position ?? count, count));
  const date = dateOnly(day.date);
  await db.itineraryStop.updateMany({ where: { dayId, position: { gte: pos } }, data: { position: { increment: 1 } } });
  const pinned = i.arriveMin != null;
  const stop = await db.itineraryStop.create({
    data: {
      dayId, placeId: place?.id ?? null, kind, title: i.title ?? (kind === "MEAL" ? "Meal break" : kind === "FREE" ? "Free time" : null), position: pos,
      durationMin: i.durationMin ?? (kind === "MEAL" ? 60 : place?.visitMinutes ?? 60), travelMode: i.travelMode ?? "WALK", priority: i.priority ?? place?.priority ?? 3,
      confirmed: pinned, arriveAt: pinned ? localToUtc(date, i.arriveMin!, trip.timezone) : null, notes: i.notes ?? null,
      bookingRequired: i.bookingRequired ?? false, booking: i.booking ?? null,
    },
  });
  if (place && !place.statuses.includes("PLANNED") && !place.statuses.includes("VISITED")) {
    await db.place.update({ where: { id: place.id }, data: { statuses: { set: [...place.statuses.filter((s) => s !== "WANT_TO_VISIT"), "PLANNED"] } } });
  }
  const r = await refreshDay(userId, tripId, dayId, { offline: opts.offline });
  return { stopId: stop.id, routingNotes: r.notes };
}

export async function nextFreeDay(userId: string, tripId: string) {
  const days = await db.tripDay.findMany({ where: { tripId }, orderBy: { dayNo: "asc" }, include: { _count: { select: { stops: true } } } });
  return days.find((d) => d._count.stops === 0) ?? days[0];
}
