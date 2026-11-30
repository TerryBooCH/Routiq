import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { GoogleError, textSearch } from "@/lib/google";
import { db } from "@/lib/db";

export const GET = route(async ({ req, user }) => {
  const f = query(req, z.object({ q: z.string().min(1).max(200), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), radiusKm: z.coerce.number().optional() }));
  try {
    const res = await textSearch(f.q, f.lat != null && f.lng != null ? { center: { lat: f.lat, lng: f.lng }, radiusM: (f.radiusKm ?? 20) * 1000 } : {});
    const saved = await db.place.findMany({ where: { userId: user.id, googlePlaceId: { in: res.map((r) => r.googlePlaceId) } }, select: { id: true, googlePlaceId: true, statuses: true } });
    const by = new Map(saved.map((s) => [s.googlePlaceId, s]));
    return { items: res.map((r) => ({ ...r, saved: by.get(r.googlePlaceId) ?? null, photoUrl: r.photoName ? `/api/google/photo?name=${encodeURIComponent(r.photoName)}` : null })) };
  } catch (e) {
    if (e instanceof GoogleError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
}, { limit: 120 });
