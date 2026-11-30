import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { buildDayView, refreshDay } from "@/server/trips";
import { localToUtc, dateOnly } from "@/lib/time";
import { modeEnum } from "@/server/google-routes";

async function own(userId: string, id: string) {
  const s = await db.itineraryStop.findFirst({ where: { id, day: { trip: { userId } } }, include: { day: { include: { trip: true } } } });
  if (!s) throw new HttpError(404, "Stop not found");
  return s;
}

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, z.object({
    durationMin: z.number().int().min(5).max(1440).optional(), arriveMin: z.number().int().min(0).max(2880).nullable().optional(), confirmed: z.boolean().optional(),
    travelMode: modeEnum.optional(), travelMin: z.number().int().min(0).max(1440).nullable().optional(), notes: z.string().max(3000).nullable().optional(),
    priority: z.number().int().min(1).max(5).optional(), booking: z.string().max(500).nullable().optional(), bookingRequired: z.boolean().optional(),
    title: z.string().max(120).nullable().optional(), acknowledge: z.object({ code: z.string().max(40), on: z.boolean() }).optional(), moveToDayId: z.string().optional(), position: z.number().int().min(0).optional(),
  }));
  const s = await own(user.id, params.id);
  const trip = s.day.trip; const date = dateOnly(s.day.date);
  const data: Record<string, unknown> = {};
  const force: string[] = [];
  if (i.durationMin !== undefined) data.durationMin = i.durationMin;
  if (i.notes !== undefined) data.notes = i.notes;
  if (i.priority !== undefined) data.priority = i.priority;
  if (i.booking !== undefined) data.booking = i.booking;
  if (i.bookingRequired !== undefined) data.bookingRequired = i.bookingRequired;
  if (i.title !== undefined) data.title = i.title;
  if (i.arriveMin !== undefined) {
    if (i.arriveMin === null) { data.confirmed = false; } // unpin: time will flow from previous stop
    else { data.arriveAt = localToUtc(date, i.arriveMin, trip.timezone); data.confirmed = true; } // editing a time pins it
  }
  if (i.confirmed !== undefined) data.confirmed = i.confirmed;
  if (i.travelMode !== undefined && i.travelMode !== s.travelMode) { data.travelMode = i.travelMode; force.push(s.id); }
  if (i.travelMin !== undefined) {
    if (i.travelMin === null) force.push(s.id);
    else { data.travelMinFromPrev = i.travelMin; data.travelSource = "manual"; data.legMode = i.travelMode ?? s.travelMode; }
  }
  if (i.acknowledge) data.overrides = i.acknowledge.on ? [...new Set([...s.overrides, i.acknowledge.code])] : s.overrides.filter((c) => c !== i.acknowledge!.code);
  if (i.moveToDayId && i.moveToDayId !== s.dayId) {
    const target = await db.tripDay.findFirst({ where: { id: i.moveToDayId, tripId: trip.id }, include: { _count: { select: { stops: true } } } });
    if (!target) throw new HttpError(404, "Target day not found");
    const pos = Math.min(i.position ?? target._count.stops, target._count.stops);
    await db.itineraryStop.updateMany({ where: { dayId: target.id, position: { gte: pos } }, data: { position: { increment: 1 } } });
    Object.assign(data, { dayId: target.id, position: pos, confirmed: false, arriveAt: null, travelMinFromPrev: null, legFromStopId: null });
  }
  await db.itineraryStop.update({ where: { id: s.id }, data });
  const r = await refreshDay(user.id, trip.id, s.dayId === (data.dayId as string | undefined) ? s.dayId : s.dayId, { forceLegs: force });
  if (data.dayId) await refreshDay(user.id, trip.id, data.dayId as string);
  const finalDay = (data.dayId as string | undefined) ?? s.dayId;
  return { ...(await buildDayView(user.id, trip.id, finalDay)), routingNotes: r.notes };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const s = await own(user.id, params.id);
  await db.itineraryStop.delete({ where: { id: s.id } });
  const rest = await db.itineraryStop.findMany({ where: { dayId: s.dayId }, orderBy: { position: "asc" } });
  await db.$transaction(rest.map((x, position) => db.itineraryStop.update({ where: { id: x.id }, data: { position } })));
  // if the place is no longer in any stop, drop the PLANNED status (visited/favourite are untouched)
  if (s.placeId) {
    const still = await db.itineraryStop.count({ where: { placeId: s.placeId } });
    if (!still) {
      const p = await db.place.findUnique({ where: { id: s.placeId } });
      if (p?.statuses.includes("PLANNED")) await db.place.update({ where: { id: p.id }, data: { statuses: p.statuses.filter((x) => x !== "PLANNED").length ? p.statuses.filter((x) => x !== "PLANNED") : ["WANT_TO_VISIT"] } });
    }
  }
  await refreshDay(user.id, s.day.tripId, s.dayId);
  return buildDayView(user.id, s.day.tripId, s.dayId);
});
