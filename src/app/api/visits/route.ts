import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route(async ({ user, req }) => {
  const placeId = req.nextUrl.searchParams.get("placeId") ?? undefined;
  const tripId = req.nextUrl.searchParams.get("tripId") ?? undefined;
  const vs = await db.visit.findMany({
    where: { userId: user.id, placeId, tripId }, orderBy: { visitedAt: "desc" }, take: 500,
    include: { photos: true, place: { select: { id: true, name: true, lat: true, lng: true, country: { select: { name: true, code: true } }, city: { select: { name: true } } } } },
  });
  return vs.map((v) => ({ ...v, photos: v.photos.map((p) => ({ id: p.id, url: `/api/files/${p.file}`, caption: p.caption })) }));
});
