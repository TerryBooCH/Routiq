import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { autocomplete, GoogleError } from "@/lib/google";

export const GET = route(async ({ req }) => {
  const f = query(req, z.object({ q: z.string().min(2).max(200), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), types: z.string().optional(), token: z.string().max(100).optional() }));
  try {
    return { suggestions: await autocomplete(f.q, { center: f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : undefined, types: f.types?.split(","), sessionToken: f.token }) };
  } catch (e) {
    if (e instanceof GoogleError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
}, { limit: 300 });
