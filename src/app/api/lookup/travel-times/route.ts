import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { TRAVEL_MODES } from "@/lib/itinerary";
import { aiAvailable } from "@/server/ai";
import { estimateTimes } from "@/server/travel-times";

export const dynamic = "force-dynamic";

const input = z.object({
  legs: z.array(z.object({
    from: z.string().trim().min(1).max(200), to: z.string().trim().min(1).max(200),
    mode: z.enum(TRAVEL_MODES).catch("other"), city: z.string().trim().max(200).default(""),
  })).min(1).max(60),
});

/** Typical travel time for each leg (AI estimate, remembered for 30 days). */
export const POST = route(async ({ user, req }) => {
  const { legs } = await body(req, input);
  if (!aiAvailable(user.ai)) return { results: legs.map(() => ({ minutes: null, note: "no-key" })), requests: 0, error: "Add an AI key in Settings > AI" };
  const limit = Number(process.env.FARE_LOOKUPS_PER_DAY) || 150;
  if (!(await rateLimit(`fare:${user.id}`, limit, 86400))) throw new HttpError(429, "Daily lookup limit reached. Try again tomorrow.");
  const r = await estimateTimes(user.ai, legs);
  for (let i = 1; i < r.requests; i++) await rateLimit(`fare:${user.id}`, limit, 86400);
  return r;
}, { limit: 20 });
