import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { geocode, GoogleError, textSearch } from "@/lib/google";

// City/address lookup for the "choose destination" control.
export const GET = route(async ({ req }) => {
  const f = query(req, z.object({ q: z.string().min(2).max(200) }));
  try {
    const g = await geocode(f.q);
    if (!g) throw new HttpError(404, "No match for that location");
    return g;
  } catch (e) {
    if (e instanceof GoogleError) {
      if (e.code === "denied") { // Geocoding API may be disabled; fall back to Places text search
        const [p] = await textSearch(f.q, { pageSize: 1 });
        if (p) return { lat: p.lat, lng: p.lng, formatted: p.address ?? p.name, countryCode: p.countryCode };
      }
      throw new HttpError(e.status, e.message, { code: e.code });
    }
    throw e;
  }
}, { limit: 120 });
