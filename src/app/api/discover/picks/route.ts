import { body, route, z } from "@/lib/api";
import { citySchema, pickSchema, pickedCities, savePicks } from "@/server/discover/picks";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => ({ cities: await pickedCities(user.id) }));

/** Keep, skip or undo places in a city (and remember which video they came from). */
export const PUT = route(async ({ user, req }) => {
  const { city, items } = await body(req, z.object({ city: citySchema, items: z.array(pickSchema).min(1).max(40) }));
  return { picks: await savePicks(user.id, city, items) };
}, { limit: 240 });
