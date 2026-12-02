import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { failure, findShops } from "@/server/food";

export const dynamic = "force-dynamic";

const input = z.object({
  city: z.string().trim().min(1).max(200),
  foods: z.array(z.string().trim().min(1).max(300)).min(1).max(30),
  /** places the traveller visits in this city (to prefer nearby branches) */
  near: z.array(z.string().trim().max(300)).max(60).default([]),
});

/** Very popular shops for a city's foods, located on the map. Takes up to about a minute. */
export const POST = route(async ({ user, req }) => {
  const { city, foods, near } = await body(req, input);
  if (!aiAvailable(user.ai)) throw new HttpError(400, "Add an AI key in Settings > AI first.");
  if (!(await rateLimit(`fare:${user.id}`, Number(process.env.FARE_LOOKUPS_PER_DAY) || 150, 86400))) throw new HttpError(429, "Daily AI limit reached. Try again tomorrow.");
  try { return { shops: await findShops(user.ai, city, foods, near) }; }
  catch (e) { throw new HttpError(502, `Couldn't find shops: ${failure(e)}`.slice(0, 300)); }
}, { limit: 20 });
