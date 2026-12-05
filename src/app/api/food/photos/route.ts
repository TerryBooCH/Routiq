import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { foodPhotos } from "@/server/food-photos";

export const dynamic = "force-dynamic";

const input = z.object({
  foods: z.array(z.object({
    name: z.string().trim().min(1).max(300),
    wiki: z.string().trim().max(300).default(""),
    city: z.string().trim().max(200).default(""),
  })).min(1).max(40),
});

/** A Wikipedia photo for each food (or null). No AI, no key. `pending` = ask again later. */
export const POST = route(async ({ user, req }) => {
  const { foods } = await body(req, input);
  if (!(await rateLimit(`photo:${user.id}`, 600, 86400))) throw new HttpError(429, "Daily limit for food photos reached. Try again tomorrow.");
  const r = await foodPhotos(foods);
  return { photos: r.map((x) => x.photo), pending: r.map((x) => x.pending) };
}, { limit: 60 });
