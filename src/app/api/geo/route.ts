import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { aiAvailable } from "@/server/ai";
import { geocodeBatch } from "@/server/geo";

export const dynamic = "force-dynamic";

const input = z.object({
  places: z.array(z.object({ q: z.string().trim().min(1).max(300), city: z.string().trim().max(200).default(""), alts: z.array(z.string().trim().max(200)).max(3).default([]) })).min(1).max(30),
  /** positions already known for the same day (to pick the right one of same-named places) */
  anchors: z.array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })).max(60).default([]),
});

/**
 * Where these places are (OpenStreetMap, then the AI for what it doesn't know). Send one day's places
 * together: same-named places are told apart by which match sits with the rest of the day. About a
 * second per new place and city; remembered ones are instant. `pending` = not tried yet: ask again.
 */
export const POST = route(async ({ user, req }) => {
  const { places, anchors } = await body(req, input);
  if (!(await rateLimit(`geo:${user.id}`, 400, 86400))) throw new HttpError(429, "Daily limit for locating places reached. Try again tomorrow.");
  const r = await geocodeBatch(places, aiAvailable(user.ai) ? user.ai : undefined, anchors);
  return { results: r.map((x) => x.point), pending: r.map((x) => x.pending) };
}, { limit: 60 });
