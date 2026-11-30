import { z } from "zod";
import { query, route, HttpError } from "@/lib/api";
import { GeoError, placeDetails } from "@/lib/osm";
import { gToInput } from "@/server/geo-draft";
import { findDuplicates } from "@/server/places";

// Full details (address, country, city, hours) for one OpenStreetMap place; used when saving it.
export const GET = route(async ({ req, user }) => {
  const { id } = query(req, z.object({ id: z.string().max(60) }));
  try {
    const g = await placeDetails(id);
    return { place: g, draft: gToInput(g), duplicates: await findDuplicates(user.id, gToInput(g)) };
  } catch (e) {
    if (e instanceof GeoError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
}, { limit: 60 });
