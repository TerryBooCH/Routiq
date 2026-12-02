import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { areas } from "@/server/areas";

export const dynamic = "force-dynamic";

const input = z.object({
  places: z.array(z.object({ q: z.string().trim().min(1).max(200), city: z.string().trim().max(200).default("") })).min(1).max(60),
});

/** The town and region each place is in (OpenStreetMap), so food lists can be grouped without overlapping. `pending` = ask again. */
export const POST = route(async ({ user, req }) => {
  const { places } = await body(req, input);
  if (!(await rateLimit(`geo:${user.id}`, 400, 86400))) throw new HttpError(429, "Daily limit for finding places reached. Try again tomorrow.");
  const r = await areas(places);
  return { areas: r.map((x) => x.area), pending: r.map((x) => x.pending) };
}, { limit: 60 });
