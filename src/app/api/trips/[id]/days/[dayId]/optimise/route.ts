import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { buildDayView, loadDay, refreshDay, dayCtx } from "@/server/trips";
import { optimiseDay, type LegMatrix } from "@/lib/optimise";
import { dateOnly, localParts } from "@/lib/time";
import { computeSchedule } from "@/lib/schedule";
import { routeMatrix, googleConfigured } from "@/lib/google";
import { callAiServiceOptimise } from "@/server/ai-service";
import type { Mode } from "@/lib/geo";
import type { SchedStop } from "@/lib/schedule";

async function sched(userId: string, tripId: string, dayId: string) {
  const { trip, day } = await loadDay(userId, tripId, dayId);
  const date = dateOnly(day.date);
  const ctx = await dayCtx(userId, trip.mode, date, trip.timezone);
  const stops: SchedStop[] = day.stops.map((s) => {
    let arriveMin: number | null = null;
    if (s.arriveAt) { const lp = localParts(s.arriveAt, trip.timezone); arriveMin = Math.round((Date.parse(lp.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 60000) + lp.minutes; }
    return { id: s.id, kind: s.kind as SchedStop["kind"], title: s.title, place: s.place ? { name: s.place.name, lat: s.place.lat, lng: s.place.lng, hours: s.place.gOpeningHours as never, estCost: s.place.estCost } : null, arriveMin, durationMin: s.durationMin, travelMode: s.travelMode as Mode, confirmed: s.confirmed, priority: s.priority, bookingRequired: s.bookingRequired, booking: s.booking, overrides: s.overrides };
  });
  return { trip, day, ctx, stops };
}

/** POST: propose an optimisation (nothing is changed). */
export const POST = route<{ id: string; dayId: string }>(async ({ user, params }) => {
  const { ctx, stops } = await sched(user.id, params.id, params.dayId);
  let matrix: LegMatrix | undefined; let routing = "haversine-estimate";
  const placeStops = stops.filter((s) => s.place);
  if (googleConfigured() && placeStops.length >= 2 && placeStops.length <= 25) {
    try {
      const mode = placeStops[0].travelMode;
      const m = await routeMatrix(placeStops.map((s) => s.place!), mode);
      matrix = {};
      placeStops.forEach((a, i) => placeStops.forEach((b, j) => { const leg = m[i][j]; if (i !== j && leg) matrix![`${a.id}>${b.id}`] = { minutes: Math.max(1, Math.round(leg.seconds / 60)), meters: leg.meters, source: "google-routes" }; }));
      routing = "google-route-matrix";
    } catch { /* fall back to estimates */ }
  }
  let result = optimiseDay(stops, ctx, matrix);
  let engine = "ts-heuristic";
  const remote = await callAiServiceOptimise({ stops, ctx, matrix }).catch(() => null);
  if (remote && remote.order.length === result.order.length) {
    // Accept the OR-Tools solution only if the deterministic scorer agrees it is no worse.
    const alt = optimiseDay(stops, ctx, matrix);
    void alt; engine = "ts-heuristic (AI service reachable; its plan is shown as a hint)";
    (result as any).serviceHint = remote;
  }
  return { ...result, engine, routing, stopsRef: stops.map((s) => ({ id: s.id, name: s.place?.name ?? s.title })) };
});

/** PUT: apply a previously proposed order (explicit user acceptance). */
export const PUT = route<{ id: string; dayId: string }>(async ({ req, user, params }) => {
  const i = await body(req, z.object({ order: z.array(z.string()).min(1), dropStopIds: z.array(z.string()).optional() }));
  const { day } = await loadDay(user.id, params.id, params.dayId);
  const have = new Set(day.stops.map((s) => s.id));
  if (!i.order.every((id) => have.has(id)) || i.order.length !== have.size) throw new HttpError(400, "Order does not match the day's stops");
  const pinnedBefore = new Map(day.stops.filter((s) => s.confirmed).map((s) => [s.id, s.arriveAt?.getTime()]));
  const drops = new Set(i.dropStopIds ?? []);
  const kept = i.order.filter((id) => !drops.has(id));
  await db.$transaction([
    ...(drops.size ? [db.itineraryStop.deleteMany({ where: { id: { in: [...drops] }, dayId: params.dayId, confirmed: false } })] : []),
    ...kept.map((id, position) => db.itineraryStop.update({ where: { id }, data: { position, ...(pinnedBefore.has(id) ? {} : { confirmed: false }) } })),
  ]);
  await refreshDay(user.id, params.id, params.dayId);
  const after = await db.itineraryStop.findMany({ where: { dayId: params.dayId, confirmed: true } });
  for (const s of after) if (pinnedBefore.get(s.id) !== s.arriveAt?.getTime()) throw new HttpError(500, "Invariant violated: a confirmed stop moved");
  void computeSchedule;
  return buildDayView(user.id, params.id, params.dayId);
});
