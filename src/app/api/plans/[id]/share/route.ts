import { randomBytes } from "node:crypto";
import { HttpError, route } from "@/lib/api";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

async function own(userId: string, id: string) {
  const p = await db.tripPlan.findFirst({ where: { id, userId }, select: { id: true, shareToken: true } });
  if (!p) throw new HttpError(404, "Trip not found");
  return p;
}

/** Turn the read-only link on (or make a new one with ?new=1, which kills the old link). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const p = await own(user.id, params.id);
  if (p.shareToken && req.nextUrl.searchParams.get("new") !== "1") return { token: p.shareToken };
  const token = randomBytes(18).toString("base64url");
  await db.tripPlan.update({ where: { id: p.id }, data: { shareToken: token } });
  return { token };
}, { limit: 30 });

/** Turn the link off: anyone who had it can no longer open the trip. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const p = await own(user.id, params.id);
  await db.tripPlan.update({ where: { id: p.id }, data: { shareToken: null } });
  return { token: null };
}, { limit: 30 });
