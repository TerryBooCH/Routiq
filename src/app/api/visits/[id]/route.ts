import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { syncVisitedStatus } from "@/server/places";
import { visitInput } from "@/server/schemas";

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, visitInput.partial());
  const ex = await db.visit.findFirst({ where: { id: params.id, userId: user.id } });
  if (!ex) throw new HttpError(404, "Visit not found");
  return db.visit.update({ where: { id: ex.id }, data: { ...i, ...(i.visitedAt ? { visitedAt: new Date(i.visitedAt) } : {}) } });
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const ex = await db.visit.findFirst({ where: { id: params.id, userId: user.id } });
  if (!ex) throw new HttpError(404, "Visit not found");
  await db.visit.delete({ where: { id: ex.id } });
  await syncVisitedStatus(ex.placeId);
  return { ok: true };
});
