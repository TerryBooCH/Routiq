/** What someone typed ("osaka", "Kyoto, Japan", "Japan") → a city or a country, from OpenStreetMap. Remembered for 180 days. */
import { cityKey, normName, type CityRef } from "@/lib/discover";
import { nominatimDetailed, type NominatimHit } from "@/server/geo";
import { cacheGet, cachePut } from "./cache";

export type Resolved = { kind: "city"; city: CityRef } | { kind: "country"; name: string; cc: string };

/** Countries that are also the city you'd visit. */
const CITY_STATES = new Set(["sg", "mc", "va", "hk", "mo"]);
/** Kinds of result that are a place to spend a day in, best first. */
const KINDS = ["city", "town", "municipality", "island", "village", "city_district", "borough", "suburb", "county", "state", "province", "region", "archipelago", "administrative"];

export function pickPlace(hits: NominatimHit[], q: string): Resolved | null {
  const asked = normName(q.split(",")[0]);
  const rank = (h: NominatimHit) => {
    const k = KINDS.indexOf(h.addresstype ?? "");
    return (h.importance ?? 0) + (normName(h.name ?? "") === asked ? 0.3 : 0) - (k < 0 ? 1 : k * 0.02);
  };
  const country = hits.find((h) => h.addresstype === "country");
  const cc = (h: NominatimHit) => (h.address?.country_code ?? "").toLowerCase();
  const [best] = hits.filter((h) => KINDS.includes(h.addresstype ?? "")).sort((a, b) => rank(b) - rank(a));
  if (country && !CITY_STATES.has(cc(country)) && (!best || (country.importance ?? 0) >= (best.importance ?? 0))) {
    return { kind: "country", name: country.name || country.address?.country || q.trim(), cc: cc(country) };
  }
  const h = best ?? (country && CITY_STATES.has(cc(country)) ? country : null);
  if (!h) return null;
  const name = h.name || h.address?.city || h.address?.town || q.split(",")[0].trim();
  return { kind: "city", city: { key: cityKey(name, cc(h)), name, country: h.address?.country ?? "", cc: cc(h), lat: Number(h.lat), lng: Number(h.lon) } };
}

/** null = no such place. Throws when OpenStreetMap can't be reached. */
export async function resolvePlace(q: string): Promise<Resolved | null> {
  const clean = q.trim().replace(/\s+/g, " ").slice(0, 200);
  if (!clean) return null;
  const key = `disc-place|v1|${normName(clean)}`;
  const hit = await cacheGet<Resolved>(key, 180);
  if (hit) return hit.data;
  const r = pickPlace(await nominatimDetailed(clean, 8), clean);
  if (r) await cachePut(key, r);
  return r;
}
