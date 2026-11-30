import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { buildDayView, loadDay, refreshDay } from "@/server/trips";

export const POST = route<{ id: string; dayId: string }>(async ({ req, user, params }) => {
  const { stopIds } = await body(req, z.object({ stopIds: z.array(z.string()).min(1) }));
  const { day } = await loadDay(user.id, params.id, params.dayId);
  const have = new Set(day.stops.map((s) => s.id));
  if (stopIds.length !== have.size || !stopIds.every((id) => have.has(id))) throw new HttpError(400, "stopIds must list every stop of the day exactly once");
  await db.$transaction(stopIds.map((id, position) => db.itineraryStop.update({ where: { id }, data: { position } })));
  // Moved stops get fresh (unpinned) times; user-pinned ones keep theirs and will be validated, never silently shifted.
  const r = await refreshDay(user.id, params.id, params.dayId);
  return { ...(await buildDayView(user.id, params.id, params.dayId)), routingNotes: r.notes };
});
