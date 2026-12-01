import { body, HttpError, route } from "@/lib/api";
import { db } from "@/lib/db";
import { planInputSchema } from "@/lib/itinerary";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
type P = { id: string };

async function own(userId: string, id: string) {
  const p = await db.tripPlan.findFirst({ where: { id, userId } });
  if (!p) throw new HttpError(404, "Itinerary not found");
  return p;
}

export const GET = route<P>(async ({ user, params }) => {
  const p = await own(user.id, params.id);
  return { id: p.id, title: p.title, startDate: p.startDate?.toISOString().slice(0, 10) ?? null, days: p.days, updatedAt: p.updatedAt };
});

export const PUT = route<P>(async ({ user, req, params }) => {
  await own(user.id, params.id);
  const input = await body(req, planInputSchema);
  const p = await db.tripPlan.update({
    where: { id: params.id },
    data: { title: input.title, startDate: input.startDate ? new Date(`${input.startDate}T00:00:00Z`) : null, days: input.days },
    select: { updatedAt: true },
  });
  return { ok: true, updatedAt: p.updatedAt };
});

export const DELETE = route<P>(async ({ user, params }) => {
  await own(user.id, params.id);
  await db.tripPlan.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
});
