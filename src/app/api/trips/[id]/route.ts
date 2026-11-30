import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { buildTripView, ownTrip, resizeDays, tripInput, validTz } from "@/server/trips";
import { dateOnly } from "@/lib/time";
import { upsertCountryCity } from "@/server/taxonomy";

export const GET = route<{ id: string }>(async ({ user, params }) => buildTripView(user.id, params.id));
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, tripInput.partial());
  const t = await ownTrip(user.id, params.id);
  const start = i.startDate ?? dateOnly(t.startDate), end = i.endDate ?? dateOnly(t.endDate);
  if (end < start) throw new HttpError(400, "End date must be on or after the start date");
  if (i.timezone && !validTz(i.timezone)) throw new HttpError(400, "Unknown timezone");
  const loc = i.countryCode ? await upsertCountryCity(user.id, i.countryCode, i.countryName) : null;
  await db.trip.update({
    where: { id: t.id },
    data: {
      ...(i.name !== undefined && { name: i.name }), ...(loc && { countryId: loc.countryId }), ...(i.cities && { cities: i.cities }),
      startDate: new Date(start), endDate: new Date(end), ...(i.travellers && { travellers: i.travellers }), ...(i.budget !== undefined && { budget: i.budget }),
      ...(i.currency && { currency: i.currency }), ...(i.timezone && { timezone: i.timezone }), ...(i.transportNotes !== undefined && { transportNotes: i.transportNotes }),
      ...(i.notes !== undefined && { notes: i.notes }), ...(i.status && { status: i.status }), ...(i.mode && { mode: i.mode }),
    },
  });
  if (start !== dateOnly(t.startDate) || end !== dateOnly(t.endDate)) await resizeDays(t.id, start, end);
  return buildTripView(user.id, t.id);
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.trip.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Trip not found");
  return { ok: true };
});
