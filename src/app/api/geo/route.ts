import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { geocodeBatch } from "@/server/geo";

export const dynamic = "force-dynamic";

const input = z.object({
  places: z.array(z.object({ q: z.string().trim().min(1).max(300), city: z.string().trim().max(200).default(""), alts: z.array(z.string().trim().max(200)).max(3).default([]) })).min(1).max(20),
});

/**
 * Where these places are (OpenStreetMap, then the AI for what it doesn't know). About a second per new
 * place; remembered ones are instant. `pending` = not tried yet (ran out of time): ask again.
 */
export const POST = route(async ({ user, req }) => {
  const { places } = await body(req, input);
  if (!(await rateLimit(`geo:${user.id}`, 400, 86400))) throw new HttpError(429, "Daily limit for locating places reached. Try again tomorrow.");
  const r = await geocodeBatch(places, aiAvailable(user.ai) ? user.ai : undefined);
  return { results: r.map((x) => x.point), pending: r.map((x) => x.pending) };
}, { limit: 60 });
