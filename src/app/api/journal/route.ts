import { z } from "zod";
import { journalInput } from "@/server/schemas";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";


const dto = (e: any) => ({ ...e, photos: e.photos?.map((p: any) => ({ id: p.id, url: `/api/files/${p.file}`, caption: p.caption })) ?? [] });

export const GET = route(async ({ user, req }) => {
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q") ?? undefined; const tripId = sp.get("tripId") ?? undefined; const country = sp.get("country") ?? undefined;
  const entries = await db.journalEntry.findMany({
    where: { userId: user.id, tripId, countryCode: country?.toUpperCase(), ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }, { tags: { has: q } }] } : {}) },
    orderBy: { entryDate: "desc" }, take: 500, include: { photos: true, trip: { select: { name: true } } },
  });
  // visits are part of the journal timeline too
  const visits = await db.visit.findMany({
    where: { userId: user.id, tripId, place: { country: country ? { code: country.toUpperCase() } : undefined }, ...(q ? { OR: [{ experience: { contains: q, mode: "insensitive" } }, { highlights: { contains: q, mode: "insensitive" } }, { place: { name: { contains: q, mode: "insensitive" } } }] } : {}) },
    orderBy: { visitedAt: "desc" }, take: 500, include: { photos: true, place: { select: { id: true, name: true, country: { select: { code: true, name: true } } } }, trip: { select: { name: true } } },
  });
  return {
    entries: entries.map((e) => ({ ...dto(e), tripName: e.trip?.name ?? null, trip: undefined })),
    visits: visits.map((v) => ({ ...dto(v), tripName: v.trip?.name ?? null, trip: undefined })),
  };
});
export const POST = route(async ({ req, user }) => {
  const i = await body(req, journalInput);
  return Response.json(await db.journalEntry.create({ data: { ...i, entryDate: new Date(i.entryDate), userId: user.id } }), { status: 201 });
});
