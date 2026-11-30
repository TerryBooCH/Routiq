import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route(async ({ user, req }) => {
  const includeDemo = req.nextUrl.searchParams.get("includeDemo") === "1";
  const places = await db.place.findMany({
    where: { userId: user.id, ...(includeDemo ? {} : { origin: { not: "DEMO" } }) },
    select: { id: true, name: true, lat: true, lng: true, statuses: true, address: true, googlePlaceId: true, category: { select: { name: true, color: true } }, country: { select: { code: true, name: true } }, city: { select: { name: true } }, gRating: true },
    take: 5000,
  });
  const trips = await db.trip.findMany({ where: { userId: user.id, ...(includeDemo ? {} : { isDemo: false }) }, select: { id: true, name: true, status: true, startDate: true, endDate: true, days: { select: { stops: { select: { place: { select: { lat: true, lng: true } } }, orderBy: { position: "asc" } } } } } });
  return {
    places,
    trips: trips.map((t) => ({ id: t.id, name: t.name, status: t.status, startDate: t.startDate, endDate: t.endDate, path: t.days.map((d) => d.stops.filter((s) => s.place).map((s) => ({ lat: s.place!.lat, lng: s.place!.lng }))) })),
  };
});
