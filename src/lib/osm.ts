import tzlookup from "tz-lookup";
import { CATEGORY_BY_ID } from "./categories";
import type { LatLng, Mode } from "./geo";
import { openNow as openNowFn, type Period } from "./hours";
import { log } from "./log";
import { parseOsmOpeningHours } from "./opening-hours";
import { localParts } from "./time";

/**
 * Free, key-less place data from OpenStreetMap services:
 *  - Nominatim  (search, geocoding, details)      https://operations.osmfoundation.org/policies/nominatim/
 *  - Overpass   (nearby places by category)       fair use
 *  - OSRM @ routing.openstreetmap.de (foot/bike/car routes + matrix)   fair use
 * These are shared public servers: Routiq throttles (≥1 request/second), caches, identifies itself with a User-Agent and
 * never fires lookups while typing. They have no SLA and OSM has NO ratings, review counts, prices or photos — those
 * fields are simply absent (never invented). For heavy use, self-host these services and point the *_URL env vars at them.
 */
export class GeoError extends Error {
  constructor(public code: "not_configured" | "quota" | "upstream" | "bad_request" | "unsupported", message: string, public status = 502) { super(message); }
}

export const geoEnabled = () => process.env.GEO_DISABLED !== "true";
const NOMINATIM = () => process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org";
const OVERPASS = () => (process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]);
const ROUTER = () => process.env.ROUTER_URL || "https://routing.openstreetmap.de";
const UA = () => `Routiq/1.0 (self-hosted personal travel planner${process.env.NOMINATIM_EMAIL ? `; ${process.env.NOMINATIM_EMAIL}` : ""})`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gates = new Map<string, number>();
/** Serialises requests per service with a minimum gap between them. */
async function throttle(host: string, gapMs: number) {
  const now = Date.now(); const at = Math.max(now, gates.get(host) ?? 0);
  gates.set(host, at + gapMs);
  if (at > now) await sleep(at - now);
}

const cache = new Map<string, { exp: number; v: unknown }>();
const TTL = 30 * 60_000;
const stats = { calls: 0, errors: 0, cacheHits: 0 };
export const geoStats = () => ({ ...stats, cacheEntries: cache.size });

async function request(url: string, init: RequestInit & { gapMs: number; key?: string }): Promise<any> {
  if (!geoEnabled()) throw new GeoError("not_configured", "External place lookups are switched off on this server (GEO_DISABLED=true).", 503);
  if (init.key) { const h = cache.get(init.key); if (h && h.exp > Date.now()) { stats.cacheHits++; return h.v; } }
  const host = new URL(url).host;
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle(host, init.gapMs);
    try {
      stats.calls++;
      const res = await fetch(url, { ...init, headers: { "User-Agent": UA(), "Accept-Language": "en", ...(init.headers as object) }, signal: AbortSignal.timeout(28_000) });
      if (res.status === 429 || res.status === 504 || res.status === 503) { last = new GeoError("quota", "The free OpenStreetMap service is busy right now — please try again in a minute.", 429); await sleep(1500 * (attempt + 1)); continue; }
      if (res.status === 400) throw new GeoError("bad_request", `The lookup was rejected: ${(await res.text()).slice(0, 200)}`, 400);
      if (!res.ok) throw new GeoError("upstream", `OpenStreetMap service responded ${res.status}.`, 502);
      const json = await res.json();
      if (init.key) cache.set(init.key, { exp: Date.now() + TTL, v: json });
      return json;
    } catch (e) {
      if (e instanceof GeoError && e.code !== "quota") { stats.errors++; throw e; }
      last = e; await sleep(600 * (attempt + 1));
    }
  }
  stats.errors++;
  log("warn", "osm upstream failure", { err: String(last) });
  throw last instanceof GeoError ? last : new GeoError("upstream", "OpenStreetMap services are temporarily unreachable.", 502);
}

// ------------------------------------------------------------------ place model
export type GPlace = {
  /** External place id, e.g. "osm:node/123456" (kept under the legacy field name used across the codebase) */
  googlePlaceId: string; name: string; address?: string; lat: number; lng: number;
  rating?: number; reviewCount?: number; priceLevel?: number; types: string[]; primaryType?: string;
  openNow?: boolean | null; hours?: Period[] | null; weekdayText?: string[]; summary?: string; website?: string;
  photoName?: string; timezone?: string; country?: string; countryCode?: string; city?: string;
  /** has a Wikipedia/Wikidata entry — a free, honest proxy for "well known" (OSM has no popularity data) */
  notable?: boolean; cuisine?: string; rawHours?: string;
};

export function osmTypes(t: Record<string, string>): string[] {
  const out = new Set<string>();
  const a = t.amenity, tr = t.tourism, h = t.historic, l = t.leisure, n = t.natural, s = t.shop;
  if (a === "restaurant" || a === "food_court") out.add("restaurant");
  if (a === "fast_food") { out.add("restaurant"); out.add("meal_takeaway"); }
  if (a === "cafe") out.add("cafe");
  if (a === "bar" || a === "pub" || a === "biergarten") out.add("bar");
  if (a === "nightclub") out.add("night_club");
  if (a === "ice_cream") out.add("ice_cream_shop");
  if (a === "place_of_worship") out.add("place_of_worship");
  if (a === "theatre" || a === "arts_centre" || a === "cinema" || a === "casino") out.add("movie_theater");
  if (a === "marketplace") out.add("market");
  if (tr === "museum") out.add("museum");
  if (tr === "gallery") out.add("art_gallery");
  if (tr === "attraction" || tr === "artwork") out.add("tourist_attraction");
  if (tr === "viewpoint") { out.add("tourist_attraction"); out.add("viewpoint"); }
  if (["hotel", "hostel", "guest_house", "motel", "apartment", "resort"].includes(tr)) out.add("lodging");
  if (tr === "zoo") out.add("zoo");
  if (tr === "aquarium") out.add("aquarium");
  if (tr === "theme_park") out.add("amusement_park");
  if (h) { out.add("historical_landmark"); if (h === "castle" || h === "fort") out.add("castle"); }
  if (l === "park" || l === "garden") out.add("park");
  if (l === "nature_reserve") { out.add("park"); out.add("natural_feature"); }
  if (l === "stadium" || l === "sports_centre") out.add("stadium");
  if (l === "water_park") { out.add("water_park"); out.add("amusement_park"); }
  if (n === "beach") out.add("beach");
  if (n === "peak" || n === "volcano") { out.add("natural_feature"); out.add("mountain"); }
  if (n === "water") out.add("natural_feature");
  if (t.waterway === "waterfall") { out.add("natural_feature"); out.add("waterfall"); }
  if (s === "bakery" || s === "pastry") out.add("bakery");
  else if (s === "mall" || s === "department_store") out.add("shopping_mall");
  else if (s) out.add("store");
  if (t.railway === "station") out.add("train_station");
  if (t.aeroway === "aerodrome") out.add("airport");
  if (!out.size) out.add(t.tourism || t.historic || t.amenity || t.leisure || t.natural || "point_of_interest");
  return [...out];
}

function addressFromTags(t: Record<string, string>) {
  const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
  return [street, t["addr:city"] || t["addr:suburb"], t["addr:postcode"]].filter(Boolean).join(", ") || undefined;
}

function placeFrom(id: string, lat: number, lng: number, t: Record<string, string>, extra: { address?: string; country?: string; countryCode?: string; city?: string } = {}): GPlace | null {
  const name = t.name || t["name:en"] || t.brand || t.operator;
  if (!name) return null;
  let tz: string | undefined; try { tz = tzlookup(lat, lng); } catch { tz = undefined; }
  const hours = parseOsmOpeningHours(t.opening_hours);
  let openNow: boolean | null = null;
  if (hours && tz) { const lp = localParts(new Date(), tz); openNow = openNowFn(hours, lp.dow, lp.minutes); }
  const types = osmTypes(t);
  return {
    googlePlaceId: id, name, lat, lng, types, primaryType: types[0], address: extra.address ?? addressFromTags(t),
    hours, openNow, website: t.website || t["contact:website"], timezone: tz, country: extra.country, countryCode: extra.countryCode, city: extra.city ?? t["addr:city"],
    notable: !!(t.wikidata || t.wikipedia), cuisine: t.cuisine, rawHours: t.opening_hours, summary: t.description,
  };
}

// ------------------------------------------------------------------ Nominatim
function fromNominatim(r: any): GPlace | null {
  const typeChar = { node: "node", way: "way", relation: "relation" }[r.osm_type as string]; if (!typeChar) return null;
  const tags: Record<string, string> = { ...(r.extratags ?? {}) };
  if (r.category && r.type && !tags[r.category]) tags[r.category] = r.type; // category=type is the primary OSM tag
  const a = r.address ?? {};
  const name = r.name || r.namedetails?.name || String(r.display_name ?? "").split(",")[0];
  tags.name = name;
  return placeFrom(`osm:${typeChar}/${r.osm_id}`, Number(r.lat), Number(r.lon), tags, {
    address: r.display_name, country: a.country, countryCode: a.country_code?.toUpperCase(), city: a.city || a.town || a.village || a.municipality || a.county,
  });
}

export async function textSearch(q: string, opts: { center?: LatLng; radiusM?: number; openNow?: boolean; pageSize?: number; type?: string; minRating?: number } = {}): Promise<GPlace[]> {
  const p = new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", extratags: "1", limit: String(Math.min(15, opts.pageSize ?? 10)) });
  if (opts.center) {
    const d = Math.min(1, (opts.radiusM ?? 20000) / 111000);
    p.set("viewbox", [opts.center.lng - d, opts.center.lat + d, opts.center.lng + d, opts.center.lat - d].join(",")); // preference, not a hard bound
  }
  const j = await request(`${NOMINATIM()}/search?${p}`, { gapMs: 1100, key: `ns:${p}` });
  let res = (Array.isArray(j) ? j : []).map(fromNominatim).filter((x): x is GPlace => !!x);
  if (opts.openNow) res = res.filter((r) => r.openNow === true);
  return res;
}

export async function placeDetails(id: string): Promise<GPlace> {
  const m = id.match(/^osm:(node|way|relation)\/(\d{1,15})$/);
  if (!m) throw new GeoError("bad_request", "Invalid place id", 400);
  const j = await request(`${NOMINATIM()}/lookup?${new URLSearchParams({ osm_ids: m[1][0].toUpperCase() + m[2], format: "jsonv2", addressdetails: "1", extratags: "1" })}`, { gapMs: 1100, key: `nd:${id}` });
  const g = Array.isArray(j) ? fromNominatim(j[0]) : null;
  if (!g) throw new GeoError("upstream", "Place not found in OpenStreetMap.", 404);
  return g;
}

export async function autocomplete(input: string, opts: { center?: LatLng } = {}) {
  return (await textSearch(input, { center: opts.center, pageSize: 5 })).map((g) => ({ placeId: g.googlePlaceId, text: g.address ?? g.name, main: g.name, secondary: g.city }));
}

export async function geocode(address: string): Promise<{ lat: number; lng: number; formatted: string; countryCode?: string } | null> {
  const p = new URLSearchParams({ q: address, format: "jsonv2", addressdetails: "1", limit: "1" });
  const j = await request(`${NOMINATIM()}/search?${p}`, { gapMs: 1100, key: `gc:${p}` });
  const r = Array.isArray(j) ? j[0] : null;
  if (!r) return null;
  return { lat: Number(r.lat), lng: Number(r.lon), formatted: r.display_name, countryCode: r.address?.country_code?.toUpperCase() };
}

// ------------------------------------------------------------------ Overpass
function clause(c: string): string {
  // "amenity=restaurant|cafe & stars & water=lake"
  return c.split("&").map((part) => {
    const [k, v] = part.trim().split("=");
    return v == null ? `["${k}"]` : v.includes("|") ? `["${k}"~"^(${v})$"]` : `["${k}"="${v}"]`;
  }).join("");
}

export function overpassQuery(center: LatLng, radiusM: number, categoryIds: string[], limit: number): string {
  const around = `(around:${Math.round(radiusM)},${center.lat.toFixed(5)},${center.lng.toFixed(5)})`;
  const sel = categoryIds.flatMap((id) => CATEGORY_BY_ID[id]?.osm ?? []).map((c) => `nwr${clause(c)}["name"]${around};`);
  return `[out:json][timeout:25];(${sel.join("")});out center tags ${limit};`;
}

export async function nearbySearch(center: LatLng, radiusM: number, categoryIds: string[], opts: { max?: number } = {}): Promise<GPlace[]> {
  const q = overpassQuery(center, Math.min(50000, Math.max(100, radiusM)), categoryIds, 120);
  let j: any; let last: unknown;
  for (const base of OVERPASS()) {
    try { j = await request(base, { method: "POST", body: new URLSearchParams({ data: q }), headers: { "Content-Type": "application/x-www-form-urlencoded" }, gapMs: 1000, key: `ov:${base}:${q}` }); last = null; break; }
    catch (e) { last = e; }
  }
  if (last) throw last;
  const seen = new Set<string>(); const out: GPlace[] = [];
  for (const el of (j?.elements ?? []) as any[]) {
    const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon; if (lat == null || lng == null) continue;
    const g = placeFrom(`osm:${el.type}/${el.id}`, lat, lng, el.tags ?? {});
    if (!g || seen.has(g.googlePlaceId)) continue; seen.add(g.googlePlaceId); out.push(g);
  }
  // well-known first (Wikipedia/Wikidata), then richer-tagged entries; final ordering happens in the ranking step
  out.sort((a, b) => Number(!!b.notable) - Number(!!a.notable) || (b.hours ? 1 : 0) - (a.hours ? 1 : 0));
  return out.slice(0, opts.max ?? 60);
}

// ------------------------------------------------------------------ Routing (OSRM)
export type RouteLeg = { meters: number; seconds: number; polyline?: string; source: "osm-routing" };
const PROFILE: Partial<Record<Mode, string>> = { WALK: "routed-foot", BICYCLE: "routed-bike", DRIVE: "routed-car" };
const lonlat = (p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;

export async function computeRoute(from: LatLng, to: LatLng, mode: Mode, _departAt?: Date): Promise<RouteLeg> {
  const prof = PROFILE[mode];
  if (!prof) throw new GeoError("unsupported", "Public-transport routing isn't available from the free routing service; a labelled estimate is used instead.", 422);
  const key = `rt:${mode}:${lonlat(from)}>${lonlat(to)}`;
  const j = await request(`${ROUTER()}/${prof}/route/v1/driving/${lonlat(from)};${lonlat(to)}?overview=full&geometries=polyline&alternatives=false`, { gapMs: 400, key });
  const r = j?.routes?.[0];
  if (!r) throw new GeoError("upstream", `No ${mode.toLowerCase()} route found between these points.`, 404);
  return { meters: Math.round(r.distance), seconds: Math.round(r.duration), polyline: r.geometry, source: "osm-routing" };
}

export async function routeMatrix(points: LatLng[], mode: Mode): Promise<(RouteLeg | null)[][]> {
  if (points.length > 10) throw new GeoError("bad_request", "Route matrix limited to 10 points per request (fair use)", 400);
  const prof = PROFILE[mode];
  if (!prof) throw new GeoError("unsupported", "Public-transport matrix not available; estimates are used.", 422);
  const coords = points.map(lonlat).join(";");
  const j = await request(`${ROUTER()}/${prof}/table/v1/driving/${coords}?annotations=duration,distance`, { gapMs: 400, key: `tb:${mode}:${coords}` });
  return points.map((_, a) => points.map((__, b) => (a === b || j?.durations?.[a]?.[b] == null ? null : { meters: Math.round(j.distances?.[a]?.[b] ?? 0), seconds: Math.round(j.durations[a][b]), source: "osm-routing" as const })));
}
