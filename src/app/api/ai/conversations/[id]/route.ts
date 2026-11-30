import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/api";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const c = await db.aiConversation.findFirst({ where: { id: params.id, userId: user.id }, include: { messages: { orderBy: { createdAt: "asc" } } } });
  if (!c) throw new HttpError(404, "Conversation not found");
  return c;
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.aiConversation.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Conversation not found");
  return { ok: true };
});
