import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { geocode, GeoError } from "@/lib/osm";

// City / address lookup for the location picker (Nominatim). Runs only on submit; results are cached.
export const GET = route(async ({ req }) => {
  const f = query(req, z.object({ q: z.string().min(2).max(200) }));
  try {
    const g = await geocode(f.q);
    if (!g) throw new HttpError(404, "No match for that location");
    return g;
  } catch (e) {
    if (e instanceof GeoError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
}, { limit: 60 });
