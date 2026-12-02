import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { describeFoods, failure } from "@/server/food";

export const dynamic = "force-dynamic";

const input = z.object({ city: z.string().trim().max(200).default(""), foods: z.array(z.string().trim().min(1).max(300)).min(1).max(40) });

/** One-line descriptions for foods already on a list (one AI request). */
export const POST = route(async ({ user, req }) => {
  const { city, foods } = await body(req, input);
  if (!aiAvailable(user.ai)) throw new HttpError(400, "Add an AI key in Settings > AI first.");
  if (!(await rateLimit(`fare:${user.id}`, Number(process.env.FARE_LOOKUPS_PER_DAY) || 150, 86400))) throw new HttpError(429, "Daily AI limit reached. Try again tomorrow.");
  try { return { descs: await describeFoods(user.ai, city, foods) }; }
  catch (e) { throw new HttpError(502, `Couldn't describe foods: ${failure(e)}`.slice(0, 300)); }
}, { limit: 30 });
