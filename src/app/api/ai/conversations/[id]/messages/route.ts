import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { runAgent } from "@/server/ai/agent";
import { AiError, type ChatMsg } from "@/lib/ai/provider";

export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, z.object({ text: z.string().trim().min(1).max(4000), location: z.object({ lat: z.number(), lng: z.number(), label: z.string().max(200).optional() }).nullish() }));
  const conv = await db.aiConversation.findFirst({ where: { id: params.id, userId: user.id }, include: { messages: { orderBy: { createdAt: "asc" }, take: 30 } } });
  if (!conv) throw new HttpError(404, "Conversation not found");
  const history: ChatMsg[] = conv.messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  const userMsg = await db.aiMessage.create({ data: { convId: conv.id, role: "user", content: i.text } });
  try {
    const r = await runAgent(user.id, history, i.text, { userId: user.id, location: i.location ?? null, locationLabel: i.location?.label });
    const msg = await db.aiMessage.create({ data: { convId: conv.id, role: "assistant", content: r.text, data: { pending: r.pending, trace: r.trace } as never } });
    if (conv.messages.length === 0) await db.aiConversation.update({ where: { id: conv.id }, data: { title: i.text.slice(0, 60) } });
    return { userMessage: userMsg, message: msg };
  } catch (e) {
    await db.aiMessage.delete({ where: { id: userMsg.id } });
    if (e instanceof AiError) throw new HttpError(e.code === "not_configured" ? 503 : 502, e.message, { code: e.code });
    throw e;
  }
}, { limit: 60 });
