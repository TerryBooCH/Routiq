import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/api";

export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.placeNote.deleteMany({ where: { id: params.id, place: { userId: user.id } } });
  if (!r.count) throw new HttpError(404, "Note not found");
  return { ok: true };
});
