import { z } from "zod";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";
import { buildDayView, loadDay, refreshDay } from "@/server/trips";

export const GET = route<{ id: string; dayId: string }>(async ({ user, params }) => buildDayView(user.id, params.id, params.dayId));
export const PATCH = route<{ id: string; dayId: string }>(async ({ req, user, params }) => {
  const i = await body(req, z.object({ notes: z.string().max(5000).nullable().optional(), city: z.string().trim().max(120).nullable().optional(), hotel: z.string().trim().max(200).nullable().optional() }));
  await loadDay(user.id, params.id, params.dayId);
  await db.tripDay.update({ where: { id: params.dayId }, data: { ...(i.notes !== undefined && { notes: i.notes }), ...(i.city !== undefined && { city: i.city || null }), ...(i.hotel !== undefined && { hotel: i.hotel || null }) } });
  return { ok: true };
});
// POST = recompute legs + schedule (replaces estimates with real road routes)
export const POST = route<{ id: string; dayId: string }>(async ({ user, params }) => {
  const day = await db.tripDay.findFirst({ where: { id: params.dayId }, include: { stops: { select: { id: true } } } });
  const r = await refreshDay(user.id, params.id, params.dayId, { forceLegs: day?.stops.map((s) => s.id) });
  return { ...(await buildDayView(user.id, params.id, params.dayId)), routingNotes: r.notes };
});
