import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { TRAVEL_MODES } from "@/lib/itinerary";
import { aiAvailable } from "@/server/ai";
import { estimateByDistance, estimateTimes } from "@/server/travel-times";

export const dynamic = "force-dynamic";

const input = z.object({
  legs: z.array(z.object({
    from: z.string().trim().min(1).max(200), to: z.string().trim().min(1).max(200),
    mode: z.enum(TRAVEL_MODES).catch("other"), city: z.string().trim().max(200).default(""),
    cities: z.array(z.string().trim().max(200)).max(4).default([]),
  })).min(1).max(60),
});

/**
 * Typical travel time for each leg: the AI's estimate (remembered for 30 days) when there's a key,
 * otherwise (or if every key fails) worked out from the distance on OpenStreetMap. Both are estimates.
 */
export const POST = route(async ({ user, req }) => {
  const { legs } = await body(req, input);
  const byDistance = async (only?: number[]) => {
    if (!(await rateLimit(`geo:${user.id}`, 400, 86400))) throw new HttpError(429, "Daily limit for finding places reached. Try again tomorrow.");
    const pick = only ?? legs.map((_, i) => i);
    const r = await estimateByDistance(pick.map((i) => legs[i]));
    return { pick, ...r };
  };
  if (!aiAvailable(user.ai)) {
    const d = await byDistance();
    return { results: d.results, requests: 0, source: "distance", error: d.error };
  }
  const limit = Number(process.env.FARE_LOOKUPS_PER_DAY) || 150;
  if (!(await rateLimit(`fare:${user.id}`, limit, 86400))) throw new HttpError(429, "Daily lookup limit reached. Try again tomorrow.");
  const r = await estimateTimes(user.ai, legs);
  for (let i = 1; i < r.requests; i++) await rateLimit(`fare:${user.id}`, limit, 86400);
  if (r.error) {
    // keys out of quota etc.: fill what the AI couldn't from the distance instead of giving up
    const missing = r.results.flatMap((x, i) => (x.minutes == null ? [i] : []));
    if (missing.length) {
      const d = await byDistance(missing);
      d.pick.forEach((i, k) => { if (d.results[k].minutes != null) r.results[i] = d.results[k]; });
      return { ...r, error: d.error };
    }
  }
  return r;
}, { limit: 20 });
