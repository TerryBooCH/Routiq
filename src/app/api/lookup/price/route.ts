import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { lookupOne, type PriceResult } from "@/server/prices";
import { fareQuery } from "@/lib/fare";

export const dynamic = "force-dynamic";

const s = (n: number) => z.string().trim().max(n).default("");
const input = z.object({
  kind: z.enum(["ride", "entry"]),
  from: s(200), to: s(200), mode: s(40), service: s(200),
  place: s(300), city: s(200), date: s(20), currency: s(8),
});

/**
 * Looks up one adult fare / adult entry price with the AI from Settings > AI (web search on).
 * Remembered answers come back straight away without asking the AI again (see src/server/prices.ts).
 * Without any key we hand back a ready-made Google search link instead.
 */
export const POST = route(async ({ user, req }): Promise<PriceResult> => {
  const q = await body(req, input);
  if (!aiAvailable(user.ai)) return { found: false, note: "no-key", searchUrl: `https://www.google.com/search?q=${encodeURIComponent(fareQuery(q))}` };
  if (!(await rateLimit(`fare:${user.id}`, Number(process.env.FARE_LOOKUPS_PER_DAY) || 150, 86400))) {
    throw new HttpError(429, "Daily price lookup limit reached. Try again tomorrow.");
  }
  return lookupOne(user.ai, q);
}, { limit: 60 });
