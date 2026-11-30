import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { executePending, type Pending } from "@/server/ai/tools";

// Executes (or rejects) an assistant-proposed action only after an explicit user click.
export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ messageId: z.string(), actionId: z.string(), decision: z.enum(["confirm", "reject"]) }));
  const msg = await db.aiMessage.findFirst({ where: { id: i.messageId, conv: { userId: user.id } } });
  const data = msg?.data as { pending?: Pending[] } | null;
  const act = data?.pending?.find((p) => p.id === i.actionId);
  if (!msg || !act) throw new HttpError(404, "Action not found");
  if (act.status !== "pending") throw new HttpError(409, `Action already ${act.status}`);
  if (i.decision === "reject") act.status = "rejected";
  else {
    try { act.result = await executePending(act, { userId: user.id }); act.status = "confirmed"; }
    catch (e) { act.status = "failed"; act.result = { error: e instanceof Error ? e.message : "Failed" }; }
  }
  await db.aiMessage.update({ where: { id: msg.id }, data: { data: data as never } });
  return act;
});
