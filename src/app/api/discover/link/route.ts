import { body, HttpError, route, z } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { AllKeysFailed } from "@/server/ai";
import { readLink } from "@/server/discover/link";
import { citySchema } from "@/server/discover/picks";
import { SourceError } from "@/server/discover/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const input = z.object({
  url: z.string().max(2000).optional(), text: z.string().max(8000).optional(), city: citySchema.nullable().optional(),
  images: z.array(z.object({ mime: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().max(4_000_000).regex(/^[A-Za-z0-9+/=]+$/) })).max(4).optional(),
}).refine((i) => i.url?.trim() || i.text?.trim() || i.images?.length, "Paste a link, a caption or a screenshot");

/** The places a video names, each found on the map. Nothing is saved: the person picks which to keep. */
export const POST = route(async ({ user, req }) => {
  const i = await body(req, input);
  if (!(await rateLimit(`discover-link:${user.id}`, 80, 86400))) throw new HttpError(429, "Daily limit for reading videos reached. Try again tomorrow.");
  try { return await readLink(user.ai, i); }
  catch (e) {
    if (e instanceof SourceError) throw new HttpError(422, e.message);
    if (e instanceof AllKeysFailed) throw new HttpError(502, `The AI couldn't read it: ${e.reasons.at(-1) ?? e.message}`.slice(0, 300));
    throw e;
  }
}, { limit: 20 });
