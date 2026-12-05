import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { failure, suggestFoods } from "@/server/food";

export const dynamic = "force-dynamic";

const input = z.object({
  city: z.string().trim().min(1).max(200),
  existing: z.array(z.string().max(300)).max(200).default([]),
  count: z.number().int().min(3).max(20).default(8),
  /** city: a big city you stay in; town: a smaller place, only food rarely found in the big cities */
  scope: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("city") }),
    z.object({ kind: z.literal("town"), parent: z.string().trim().max(200), bigCities: z.array(z.string().trim().max(200)).max(30) }),
  ]).default({ kind: "city" }),
});

/** Foods worth trying in a city, minus what's already on the list. */
export const POST = route(async ({ user, req }) => {
  const { city, existing, count, scope } = await body(req, input);
  if (!aiAvailable(user.ai)) throw new HttpError(400, "Add an AI key in Settings > AI first.");
  if (!(await rateLimit(`fare:${user.id}`, Number(process.env.FARE_LOOKUPS_PER_DAY) || 150, 86400))) throw new HttpError(429, "Daily AI limit reached. Try again tomorrow.");
  try { return { foods: await suggestFoods(user.ai, city, existing, count, scope) }; }
  catch (e) { throw new HttpError(502, `Couldn't suggest foods: ${failure(e)}`.slice(0, 300)); }
}, { limit: 30 });
