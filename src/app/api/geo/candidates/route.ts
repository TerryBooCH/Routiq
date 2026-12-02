import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { candidates } from "@/server/geo";

export const dynamic = "force-dynamic";

const input = z.object({
  q: z.string().trim().min(1).max(300), city: z.string().trim().max(200).default(""),
  alts: z.array(z.string().trim().max(200)).max(3).default([]),
});

/** All the places a name could mean around the day's cities (OpenStreetMap), to pick the right one. */
export const POST = route(async ({ user, req }) => {
  const g = await body(req, input);
  if (!(await rateLimit(`geo:${user.id}`, 400, 86400))) throw new HttpError(429, "Daily limit for locating places reached. Try again tomorrow.");
  return { candidates: (await candidates(g)).map(({ lat, lng, label }) => ({ lat, lng, label: label ?? "" })) };
}, { limit: 60 });
