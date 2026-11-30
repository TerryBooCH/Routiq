import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { GeoError, textSearch } from "@/lib/osm";
import { db } from "@/lib/db";

// Place search on OpenStreetMap (Nominatim). Runs only when the user submits a search.
export const GET = route(async ({ req, user }) => {
  const f = query(req, z.object({ q: z.string().min(1).max(200), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), radiusKm: z.coerce.number().optional() }));
  try {
    const res = await textSearch(f.q, f.lat != null && f.lng != null ? { center: { lat: f.lat, lng: f.lng }, radiusM: (f.radiusKm ?? 20) * 1000 } : {});
    const saved = await db.place.findMany({ where: { userId: user.id, googlePlaceId: { in: res.map((r) => r.googlePlaceId) } }, select: { id: true, googlePlaceId: true, statuses: true } });
    const by = new Map(saved.map((s) => [s.googlePlaceId, s]));
    return { items: res.map((r) => ({ ...r, saved: by.get(r.googlePlaceId) ?? null, photoUrl: null })) };
  } catch (e) {
    if (e instanceof GeoError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
}, { limit: 60 });
