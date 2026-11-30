import { db } from "@/lib/db";
import { body, route } from "@/lib/api";
import { createTrip, effectiveStatus, tripInput } from "@/server/trips";
import { dateOnly } from "@/lib/time";

export const GET = route(async ({ user, req }) => {
  const includeArchived = req.nextUrl.searchParams.get("archived") === "1";
  const trips = await db.trip.findMany({ where: { userId: user.id, ...(includeArchived ? {} : { status: { not: "ARCHIVED" } }) }, orderBy: { startDate: "desc" }, include: { country: true, _count: { select: { days: true } }, days: { select: { _count: { select: { stops: true } } } } } });
  return trips.map((t) => ({
    id: t.id, name: t.name, country: t.country?.name ?? null, countryCode: t.country?.code ?? null, cities: t.cities, startDate: dateOnly(t.startDate), endDate: dateOnly(t.endDate),
    status: effectiveStatus(t.status, dateOnly(t.startDate), dateOnly(t.endDate)), days: t._count.days, stops: t.days.reduce((s, d) => s + d._count.stops, 0), budget: t.budget, currency: t.currency, isDemo: t.isDemo,
    cover: t.coverImage ? `/api/files/${t.coverImage}` : null,
  }));
});
export const POST = route(async ({ req, user }) => Response.json(await createTrip(user.id, await body(req, tripInput)), { status: 201 }));
