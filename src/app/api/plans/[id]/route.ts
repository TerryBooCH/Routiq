import { body, HttpError, route, z } from "@/lib/api";
import { db } from "@/lib/db";
import { parseDays, parseExtras, planInputSchema } from "@/lib/itinerary";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
type P = { id: string };

async function ownPlan(userId: string, id: string) {
  const p = await db.tripPlan.findFirst({ where: { id, userId } });
  if (!p) throw new HttpError(404, "Trip not found");
  return p;
}

export const GET = route<P>(async ({ user, params }) => {
  const p = await ownPlan(user.id, params.id);
  return view(p);
});

const view = (p: { id: string; title: string; startDate: Date | null; days: unknown; extras: unknown; updatedAt: Date }) =>
  ({ id: p.id, title: p.title, startDate: p.startDate?.toISOString().slice(0, 10) ?? null, days: parseDays(p.days), extras: parseExtras(p.extras), updatedAt: p.updatedAt });

/**
 * Save the whole trip. With `baseUpdatedAt` (the version the editor started from), the save only goes
 * through if nobody saved in between; otherwise 409 with the current trip, so the editor can merge
 * instead of overwriting changes made on another device.
 */
export const PUT = route<P>(async ({ user, req, params }) => {
  await ownPlan(user.id, params.id);
  const raw = await body(req, z.record(z.string(), z.unknown()));
  const input = planInputSchema.parse(raw);
  const base = typeof raw.baseUpdatedAt === "string" ? new Date(raw.baseUpdatedAt) : null;
  const data = { title: input.title, startDate: input.startDate ? new Date(`${input.startDate}T00:00:00Z`) : null, days: input.days, extras: input.extras };
  if (base && !Number.isNaN(base.getTime())) {
    const n = await db.tripPlan.updateMany({ where: { id: params.id, userId: user.id, updatedAt: base }, data });
    if (n.count === 0) throw new HttpError(409, "This trip was changed on another device", { current: view(await ownPlan(user.id, params.id)) });
  } else {
    await db.tripPlan.update({ where: { id: params.id }, data });
  }
  const p = await db.tripPlan.findUniqueOrThrow({ where: { id: params.id }, select: { updatedAt: true } });
  return { ok: true, updatedAt: p.updatedAt };
});

export const DELETE = route<P>(async ({ user, params }) => {
  await ownPlan(user.id, params.id);
  await db.tripPlan.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
});
