import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { journalInput } from "@/server/schemas";

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, journalInput.partial());
  const r = await db.journalEntry.updateMany({ where: { id: params.id, userId: user.id }, data: { ...i, ...(i.entryDate ? { entryDate: new Date(i.entryDate) } : {}) } });
  if (!r.count) throw new HttpError(404, "Entry not found");
  return { ok: true };
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.journalEntry.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Entry not found");
  return { ok: true };
});
