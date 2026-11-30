import { z } from "zod";
import { query, route } from "@/lib/api";
import { discover, savedNearby } from "@/server/discover";

const qs = z.object({
  lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.1).max(50).default(5), categories: z.string().default(""), q: z.string().max(200).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(), minReviews: z.coerce.number().int().min(0).optional(), maxPrice: z.coerce.number().int().min(0).max(4).optional(),
  openNow: z.enum(["1", "true"]).optional(), preset: z.enum(["hidden_gems", "cheap_eats", "popular"]).optional(), tag: z.string().optional(),
  favourites: z.enum(["1", "true"]).optional(), visited: z.enum(["yes", "no"]).optional(), sort: z.enum(["score", "distance", "rating", "reviews"]).optional(),
  limit: z.coerce.number().int().min(1).max(60).optional(), saved: z.enum(["1", "true"]).optional(),
});

export const GET = route(async ({ req, user }) => {
  const f = query(req, qs);
  const radiusM = f.radiusKm * 1000;
  const [res, saved] = await Promise.all([
    discover(user.id, { lat: f.lat, lng: f.lng, radiusM, categories: f.categories ? f.categories.split(",") : [], q: f.q, minRating: f.minRating, minReviews: f.minReviews, maxPrice: f.maxPrice, openNow: !!f.openNow, preset: f.preset, tag: f.tag, favouritesOnly: !!f.favourites, visited: f.visited, sort: f.sort, limit: f.limit }),
    f.saved ? savedNearby(user.id, f.lat, f.lng, radiusM) : Promise.resolve([]),
  ]);
  return { ...res, saved };
}, { limit: 240 });
