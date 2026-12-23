import { HttpError, query, route, z } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { resolvePlace } from "@/server/discover/city";
import { countryRanking } from "@/server/discover/rank";
import { SourceError } from "@/server/discover/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** A country's top 10 and the cities you'd need to see them. */
export const GET = route(async ({ user, req }) => {
  const { name } = query(req, z.object({ name: z.string().trim().min(2).max(120) }));
  let r;
  try { r = await resolvePlace(name); } catch { throw new HttpError(502, "Couldn't look that country up just now. Try again in a minute."); }
  if (r?.kind !== "country") throw new HttpError(404, r ? `${r.city.name} is a city. Search for it on Discover instead.` : `Couldn't find a country called "${name}".`);
  try {
    return await countryRanking(user.ai, r.name, r.cc, async () => {
      if (!(await rateLimit(`discover:${user.id}`, Number(process.env.DISCOVER_PER_DAY) || 60, 86400))) throw new HttpError(429, "That's a lot of new searches for one day. New ones work again tomorrow.");
    });
  } catch (e) { if (e instanceof SourceError) throw new HttpError(502, e.message); throw e; }
}, { limit: 60 });
