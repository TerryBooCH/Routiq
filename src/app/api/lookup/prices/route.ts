import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { BATCH, lookupEntries } from "@/server/prices";

export const dynamic = "force-dynamic";

const input = z.object({
  places: z.array(z.object({ place: z.string().trim().min(1).max(300), city: z.string().trim().max(200).default("") })).min(1).max(BATCH * 3),
  currency: z.string().trim().max(8).default(""),
  /** look estimates up again instead of reusing remembered ones */
  recheck: z.boolean().default(false),
});

/** Adult entry prices + opening days for several places: remembered ones straight away, the rest in one AI request per city. */
export const POST = route(async ({ user, req }) => {
  const { places, currency, recheck } = await body(req, input);
  if (!aiAvailable(user.ai)) return { results: places.map(() => ({ found: false, note: "no-key", searchUrl: "" })), requests: 0, cached: 0 };
  // each AI request counts as one lookup towards the daily limit; remembered prices are free
  const limit = Number(process.env.FARE_LOOKUPS_PER_DAY) || 150;
  if (!(await rateLimit(`fare:${user.id}`, limit, 86400))) throw new HttpError(429, "Daily price lookup limit reached. Try again tomorrow.");
  const r = await lookupEntries(user.ai, places, currency, { recheck });
  for (let i = 1; i < r.requests; i++) await rateLimit(`fare:${user.id}`, limit, 86400);
  return r;
}, { limit: 30 });
