import { HttpError, query, route, z } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { CATEGORIES } from "@/lib/discover";
import { resolvePlace } from "@/server/discover/city";
import { picksFor } from "@/server/discover/picks";
import { buildRanking, knownRanking } from "@/server/discover/rank";
import { SourceError } from "@/server/discover/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const q = z.object({ city: z.string().trim().min(1).max(200), cat: z.enum(CATEGORIES).default("sights"), refresh: z.literal("1").optional() });

/** What's popular in a city: { kind: "city", ranking, picks }, or { kind: "country" } when a country was typed. */
export const GET = route(async ({ user, req }) => {
  const { city, cat, refresh } = query(req, q);
  let r;
  try { r = await resolvePlace(city); } catch { throw new HttpError(502, "Couldn't look that place up just now. Try again in a minute."); }
  if (!r) throw new HttpError(404, `Couldn't find "${city}". Check the spelling, or add the country.`);
  if (r.kind === "country") return r;
  const known = refresh ? null : await knownRanking(user.ai, r.city, cat);
  if (known) return { kind: "city", ranking: known, picks: await picksFor(user.id, r.city.key) };
  if (!(await rateLimit(`discover:${user.id}`, Number(process.env.DISCOVER_PER_DAY) || 60, 86400))) throw new HttpError(429, "That's a lot of new searches for one day. Cities you've already looked at still open; new ones work again tomorrow.");
  try { return { kind: "city", ranking: await buildRanking(user.ai, r.city, cat), picks: await picksFor(user.id, r.city.key) }; }
  catch (e) { if (e instanceof SourceError) throw new HttpError(502, e.message); throw e; }
}, { limit: 60 });
