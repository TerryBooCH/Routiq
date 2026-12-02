/**
 * Which town and which region (prefecture / state / province) a place belongs to, from OpenStreetMap,
 * so food lists don't overlap: with a "Shiga" list on the trip, Otsu and Omi-Hachiman go under it
 * instead of getting lists of their own. Remembered in PriceCache (found 180 days, not found 7).
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { distanceKm } from "@/lib/geo";
import { cityCentre, nominatimDetailed, type NominatimHit } from "@/server/geo";

/** town: the city / town / village it's in; region: the prefecture etc.; regionKey: stable id for the region (ISO code when known) */
export type Area = { town: string; region: string; regionKey: string; isRegion: boolean };
/** q: the place; city: the day's main city, to look nearby (leave empty for a place that is itself a city or region) */
export type AreaQuery = { q: string; city: string };

const TOWN_TYPES = new Set(["city", "town", "village", "municipality", "hamlet"]);
const REGION_TYPES = new Set(["state", "province", "region"]);
const FOUND_DAYS = 180, MISSING_DAYS = 7, MAX_KM = 80;

export const normPlace = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/\b(prefecture|city|town|village|ward|station|stn)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, "").trim();

/** One Nominatim result → the area it's in. */
export function areaOf(h: NominatimHit, q: string): Area | null {
  const a = h.address ?? {};
  const region = a.state ?? a.province ?? a.region ?? "";
  const regionKey = (a["ISO3166-2-lvl4"] ?? a["ISO3166-2-lvl3"] ?? "").toUpperCase() || (region ? `n:${normPlace(region)}` : "");
  const type = h.addresstype ?? "";
  if (REGION_TYPES.has(type)) {
    const name = h.name || region;
    return { town: "", region: name, regionKey: regionKey || `n:${normPlace(name)}`, isRegion: true };
  }
  const town = TOWN_TYPES.has(type) && normPlace(h.name ?? "") === normPlace(q) ? (h.name ?? "") : (a.city ?? a.town ?? a.village ?? a.municipality ?? (TOWN_TYPES.has(type) ? h.name ?? "" : ""));
  if (!town && !region) return null;
  return { town, region, regionKey, isRegion: false };
}

/**
 * The best match for a name. A name that is both a city and a region ("Gifu", "Kyoto") means the city:
 * it's the smaller of the two, and as a region it would swallow every other place nearby.
 */
export function pickArea(hits: NominatimHit[], q: string): Area | null {
  const same = (h: NominatimHit) => normPlace(h.name ?? "") === normPlace(q);
  const town = hits.find((h) => TOWN_TYPES.has(h.addresstype ?? "") && same(h));
  if (town) return areaOf(town, q);
  const region = hits.find((h) => REGION_TYPES.has(h.addresstype ?? "") && same(h));
  if (region) return areaOf(region, q);
  for (const h of hits) { const a = areaOf(h, q); if (a) return a; }
  return null;
}

const key = (g: AreaQuery) => ["area", "v1", normPlace(g.q), normPlace(g.city)].join("|");

export async function areas(qs: AreaQuery[], deadlineMs = 40_000): Promise<{ area: Area | null; pending: boolean }[]> {
  const deadline = Date.now() + deadlineMs;
  const keys = qs.map(key);
  const out = new Map<string, Area | null>();
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: [...new Set(keys)] } } });
    const now = Date.now();
    for (const r of rows as { key: string; found: boolean; data: unknown; updatedAt: Date }[]) {
      if ((now - r.updatedAt.getTime()) / 86_400_000 <= (r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, r.found ? (r.data as Area) : null);
    }
  } catch (e) { log("warn", "area cache read failed", { err: String(e) }); }

  for (const [i, g] of qs.entries()) {
    if (out.has(keys[i])) continue;
    if (Date.now() > deadline) break; // the rest next time
    try {
      const self = !g.city.trim() || normPlace(g.city) === normPlace(g.q);
      const near = self ? null : await cityCentre(g.city);
      let hits = await nominatimDetailed(self ? g.q : `${g.q}, ${g.city}`);
      if (!hits.length && !self) hits = await nominatimDetailed(g.q);
      if (near) hits = hits.filter((h) => distanceKm({ lat: Number(h.lat), lng: Number(h.lon) }, near) <= MAX_KM);
      const a = pickArea(hits, g.q);
      out.set(keys[i], a);
      const data = (a ?? {}) as unknown as Prisma.InputJsonValue;
      await db.priceCache.upsert({ where: { key: keys[i] }, create: { key: keys[i], found: !!a, data }, update: { found: !!a, data } }).catch(() => {});
    } catch (e) {
      log("warn", "area lookup failed", { q: g.q, err: String(e) }); // network trouble: not remembered, try again later
    }
  }
  return keys.map((k) => ({ area: out.get(k) ?? null, pending: !out.has(k) }));
}
