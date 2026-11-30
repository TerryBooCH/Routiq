import { db } from "@/lib/db";
import { daysBetweenInclusive, dateOnly } from "@/lib/time";

export async function computeStats(userId: string, includeDemo: boolean) {
  const placeWhere = { userId, ...(includeDemo ? {} : { origin: { not: "DEMO" as const } }) };
  const tripWhere = { userId, ...(includeDemo ? {} : { isDemo: false }) };
  const visits = await db.visit.findMany({ where: { userId, place: placeWhere }, include: { place: { include: { country: true, city: true, category: true } } } });
  const visitedPlaces = await db.place.findMany({ where: { ...placeWhere, statuses: { has: "VISITED" } }, include: { country: true, city: true, category: true } });
  // a place counts as visited if it has the VISITED status OR any visit record
  const visitedMap = new Map(visitedPlaces.map((p) => [p.id, p]));
  for (const v of visits) visitedMap.set(v.place.id, v.place as never);
  const vp = [...visitedMap.values()];

  const countBy = <T,>(items: T[], key: (t: T) => string | null | undefined) => {
    const m = new Map<string, number>();
    for (const i of items) { const k = key(i); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  };
  const trips = await db.trip.findMany({ where: tripWhere, include: { country: true, days: { include: { stops: { select: { travelMetersFromPrev: true, travelSource: true } } } } } });
  const today = new Date().toISOString().slice(0, 10);
  const done = trips.filter((t) => t.status === "COMPLETED" || (t.status !== "PLANNING" && t.status !== "ARCHIVED" && dateOnly(t.endDate) < today) || t.status === "ARCHIVED");
  const ongoing = trips.filter((t) => t.status === "ONGOING");
  const travelDays = done.reduce((s, t) => s + daysBetweenInclusive(dateOnly(t.startDate), dateOnly(t.endDate)), 0)
    + ongoing.reduce((s, t) => s + Math.max(0, Math.min(daysBetweenInclusive(dateOnly(t.startDate), today), daysBetweenInclusive(dateOnly(t.startDate), dateOnly(t.endDate)))), 0);

  // Only real, provider-measured routing legs count towards distance (never estimates).
  const legs = done.flatMap((t) => t.days.flatMap((d) => d.stops)).filter((s) => s.travelSource === "google-routes" && s.travelMetersFromPrev);
  const distanceKm = legs.length ? Math.round(legs.reduce((s, l) => s + (l.travelMetersFromPrev ?? 0), 0) / 100) / 10 : null;

  const countries = new Set<string>();
  for (const p of vp) if (p.country) countries.add(p.country.code);
  for (const t of done) if (t.country) countries.add(t.country.code);
  const cities = new Set(vp.filter((p) => p.city).map((p) => `${p.country?.code}:${p.city!.name}`));

  const favs = await db.place.findMany({ where: { ...placeWhere, statuses: { has: "FAVOURITE" } }, include: { city: true, country: true }, take: 50, orderBy: { updatedAt: "desc" } });
  const countryRows = await db.country.findMany({ where: { userId }, select: { code: true, name: true } });
  const nameOf = new Map(countryRows.map((c) => [c.code, c.name]));
  return {
    includeDemo,
    countriesVisited: countries.size, countryList: [...countries].map((c) => ({ code: c, name: nameOf.get(c) ?? c })),
    citiesVisited: cities.size, placesVisited: vp.length, totalVisits: visits.length,
    totalTrips: trips.length, completedTrips: done.length, totalTravelDays: travelDays,
    totalDistanceKm: distanceKm,
    distanceNote: distanceKm == null ? "No provider-measured route distances recorded yet — distance is not estimated." : "Sum of Google-routed legs inside completed trips (excludes flights).",
    mostVisitedCountries: countBy(visits, (v) => v.place.country?.name).slice(0, 8),
    mostVisitedCities: countBy(visits, (v) => v.place.city?.name).slice(0, 8),
    mostVisitedCategories: countBy(visits, (v) => v.place.category?.name).slice(0, 8),
    favouriteDestinations: favs.map((p) => ({ id: p.id, name: p.name, city: p.city?.name ?? null, country: p.country?.name ?? null })),
    savedPlaces: await db.place.count({ where: placeWhere }),
    demoPresent: (await db.place.count({ where: { userId, origin: "DEMO" } })) > 0,
  };
}
