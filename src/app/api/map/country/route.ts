import { z } from "zod";
import { db } from "@/lib/db";
import { query, route, HttpError } from "@/lib/api";

export const GET = route(async ({ user, req }) => {
  const { code } = query(req, z.object({ code: z.string().length(2) }));
  const country = await db.country.findFirst({ where: { userId: user.id, code: code.toUpperCase() }, include: { cities: true } });
  if (!country) throw new HttpError(404, "No data for that country");
  const [places, trips, visits, journal] = await Promise.all([
    db.place.findMany({ where: { userId: user.id, countryId: country.id }, select: { id: true, name: true, statuses: true, city: { select: { name: true } }, lat: true, lng: true } }),
    db.trip.findMany({ where: { userId: user.id, countryId: country.id }, select: { id: true, name: true, status: true, startDate: true, endDate: true } }),
    db.visit.findMany({ where: { userId: user.id, place: { countryId: country.id } }, orderBy: { visitedAt: "asc" }, select: { id: true, visitedAt: true, placeId: true, photos: { select: { file: true } } } }),
    db.journalEntry.findMany({ where: { userId: user.id, countryCode: country.code }, select: { id: true, title: true, entryDate: true } }),
  ]);
  const visitedIds = new Set([...places.filter((p) => p.statuses.includes("VISITED")).map((p) => p.id), ...visits.map((v) => v.placeId)]);
  const vcities = new Set(places.filter((p) => visitedIds.has(p.id) && p.city).map((p) => p.city!.name));
  return {
    code: country.code, name: country.name, notes: country.notes, visited: visitedIds.size > 0 || trips.some((t) => t.status === "COMPLETED"),
    citiesVisited: [...vcities], placesVisited: places.filter((p) => visitedIds.has(p.id)), placesSaved: places.filter((p) => !visitedIds.has(p.id)),
    firstVisit: visits[0]?.visitedAt ?? null, lastVisit: visits.at(-1)?.visitedAt ?? null, trips, journal,
    photos: visits.flatMap((v) => v.photos.map((p) => `/api/files/${p.file}`)).slice(0, 24),
  };
});
export const PATCH = route(async ({ user, req }) => {
  const j = z.object({ code: z.string().length(2), notes: z.string().max(10000) }).parse(await req.json());
  await db.country.updateMany({ where: { userId: user.id, code: j.code.toUpperCase() }, data: { notes: j.notes } });
  return { ok: true };
});
