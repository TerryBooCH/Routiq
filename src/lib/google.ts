import { env } from "./env";
import { log } from "./log";
import { BudgetError, reserve, type Bucket } from "./google-budget";
import type { LatLng, Mode } from "./geo";
import type { Period } from "./hours";

export class GoogleError extends Error {
  constructor(public code: "not_configured" | "quota" | "denied" | "upstream" | "bad_request", message: string, public status = 502) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Small in-memory cache for response data that Google's terms allow caching only briefly. Never persisted.
const cache = new Map<string, { exp: number; v: unknown }>();
const TTL = 15 * 60_000; // in-memory only; never persisted (Google caching terms)
const usage = { calls: 0, errors: 0, quota: 0, since: new Date().toISOString() };
export const googleUsage = () => ({ ...usage, cacheEntries: cache.size });

export const googleConfigured = () => !!env.googleServerKey;

/** Ledger check: converts a Routiq budget refusal into a quota-style GoogleError WITHOUT contacting Google. */
async function spend(bucket: Bucket, units = 1) {
  try { await reserve(bucket, units); }
  catch (e) { if (e instanceof BudgetError) throw new GoogleError("quota", e.message, 429); throw e; }
}

async function gfetch(url: string, init: { method?: string; body?: unknown; fieldMask?: string }, cacheKey: string | undefined, bucket: Bucket, units = 1): Promise<any> {
  if (!env.googleServerKey) throw new GoogleError("not_configured", "GOOGLE_MAPS_SERVER_KEY is not set. Add it in .env to enable Google Places and Routes.", 503);
  if (cacheKey) {
    const hit = cache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return hit.v;
  }
  await spend(bucket, units); // cache hits above are free; everything below can be billed
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      usage.calls++;
      const res = await fetch(url, {
        method: init.method ?? "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": env.googleServerKey,
          ...(init.fieldMask ? { "X-Goog-FieldMask": init.fieldMask } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 429) { usage.quota++; throw new GoogleError("quota", "Google Maps quota exceeded. Try again later or check billing/quota in Google Cloud Console.", 429); }
      if (res.status === 403 || res.status === 401) {
        const t = await res.text();
        throw new GoogleError("denied", `Google rejected the request (${res.status}). Check that the API is enabled and the key restrictions allow this server. ${t.slice(0, 200)}`, 502);
      }
      if (res.status === 400) throw new GoogleError("bad_request", `Google rejected the request: ${(await res.text()).slice(0, 300)}`, 400);
      if (res.status >= 500) throw new Error(`upstream ${res.status}`);
      if (!res.ok) throw new GoogleError("upstream", `Google responded ${res.status}`, 502);
      const json = await res.json();
      if (cacheKey) cache.set(cacheKey, { exp: Date.now() + TTL, v: json });
      return json;
    } catch (e) {
      lastErr = e;
      if (e instanceof GoogleError) { usage.errors++; throw e; }
      await sleep(300 * 2 ** attempt); // retry transient/network errors with backoff
    }
  }
  usage.errors++;
  log("warn", "google upstream failure", { err: String(lastErr) });
  throw new GoogleError("upstream", "Google Maps is temporarily unreachable.", 502);
}

// ---------- Places API (New) ----------
export type GPlace = {
  googlePlaceId: string; name: string; address?: string; lat: number; lng: number;
  rating?: number; reviewCount?: number; priceLevel?: number; types: string[]; primaryType?: string;
  openNow?: boolean | null; hours?: Period[] | null; weekdayText?: string[]; summary?: string; website?: string;
  photoName?: string; timezone?: string; country?: string; countryCode?: string; city?: string;
};

const PRICE: Record<string, number> = {
  PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

// Field masks decide the billing SKU, so they are deliberately minimal: rating/review count/price/hours put a call in the
// Enterprise tier (unavoidable for ranking); editorialSummary, websiteUri and photos (Enterprise+Atmosphere / Pro extras) are
// left out. Photos are only requested when GOOGLE_PHOTOS=true.
export const photosEnabled = () => process.env.GOOGLE_PHOTOS === "true";
const LIST_FIELDS = () => [
  "places.id", "places.displayName", "places.formattedAddress", "places.location", "places.rating", "places.userRatingCount",
  "places.priceLevel", "places.types", "places.primaryType", "places.currentOpeningHours.openNow", "places.regularOpeningHours.periods",
  "places.addressComponents", "places.timeZone", ...(photosEnabled() ? ["places.photos.name"] : []),
].join(",");
const DETAIL_FIELDS = () => LIST_FIELDS().replace(/places\./g, "") + ",regularOpeningHours.weekdayDescriptions";

function mapPlace(p: any): GPlace {
  const comps: any[] = p.addressComponents ?? [];
  const find = (t: string) => comps.find((c) => c.types?.includes(t));
  return {
    googlePlaceId: p.id,
    name: p.displayName?.text ?? "Unnamed place",
    address: p.formattedAddress,
    lat: p.location?.latitude, lng: p.location?.longitude,
    rating: p.rating, reviewCount: p.userRatingCount,
    priceLevel: p.priceLevel ? PRICE[p.priceLevel] : undefined,
    types: p.types ?? [], primaryType: p.primaryType,
    openNow: p.currentOpeningHours?.openNow ?? null,
    hours: p.regularOpeningHours?.periods ?? null,
    weekdayText: p.regularOpeningHours?.weekdayDescriptions,
    summary: p.editorialSummary?.text,
    website: p.websiteUri,
    photoName: p.photos?.[0]?.name,
    timezone: p.timeZone?.id,
    country: find("country")?.longText, countryCode: find("country")?.shortText,
    city: (find("locality") ?? find("postal_town") ?? find("administrative_area_level_1"))?.longText,
  };
}

export async function textSearch(q: string, opts: { center?: LatLng; radiusM?: number; type?: string; openNow?: boolean; minRating?: number; pageSize?: number } = {}): Promise<GPlace[]> {
  const body: any = { textQuery: q, pageSize: opts.pageSize ?? 20 };
  if (opts.center) body.locationBias = { circle: { center: { latitude: opts.center.lat, longitude: opts.center.lng }, radius: Math.min(50000, opts.radiusM ?? 20000) } };
  if (opts.type) body.includedType = opts.type;
  if (opts.openNow) body.openNow = true;
  if (opts.minRating) body.minRating = opts.minRating;
  const key = "ts:" + JSON.stringify(body);
  const j = await gfetch("https://places.googleapis.com/v1/places:searchText", { body, fieldMask: LIST_FIELDS() }, key, "places_search");
  return (j.places ?? []).map(mapPlace).filter((p: GPlace) => p.lat != null);
}

export async function nearbySearch(center: LatLng, radiusM: number, includedTypes: string[], opts: { max?: number; rank?: "POPULARITY" | "DISTANCE" } = {}): Promise<GPlace[]> {
  const body: any = {
    includedTypes, maxResultCount: Math.min(20, opts.max ?? 20), rankPreference: opts.rank ?? "POPULARITY",
    locationRestriction: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: Math.min(50000, Math.max(1, radiusM)) } },
  };
  const key = "nb:" + JSON.stringify(body);
  const j = await gfetch("https://places.googleapis.com/v1/places:searchNearby", { body, fieldMask: LIST_FIELDS() }, key, "places_search");
  return (j.places ?? []).map(mapPlace).filter((p: GPlace) => p.lat != null);
}

export async function placeDetails(id: string): Promise<GPlace> {
  if (!/^[\w-]{10,200}$/.test(id)) throw new GoogleError("bad_request", "Invalid place id", 400);
  const j = await gfetch(`https://places.googleapis.com/v1/places/${id}`, { method: "GET", fieldMask: DETAIL_FIELDS() }, "pd:" + id, "places_details");
  return mapPlace(j);
}

export async function autocomplete(input: string, opts: { center?: LatLng; types?: string[]; sessionToken?: string } = {}) {
  const body: any = { input, sessionToken: opts.sessionToken };
  if (opts.center) body.locationBias = { circle: { center: { latitude: opts.center.lat, longitude: opts.center.lng }, radius: 50000 } };
  if (opts.types) body.includedPrimaryTypes = opts.types;
  const j = await gfetch("https://places.googleapis.com/v1/places:autocomplete", { body }, undefined, "autocomplete");
  return (j.suggestions ?? []).filter((s: any) => s.placePrediction).map((s: any) => ({
    placeId: s.placePrediction.placeId as string,
    text: s.placePrediction.text?.text as string,
    main: s.placePrediction.structuredFormat?.mainText?.text as string,
    secondary: s.placePrediction.structuredFormat?.secondaryText?.text as string | undefined,
  }));
}

export async function geocode(address: string): Promise<{ lat: number; lng: number; formatted: string; countryCode?: string } | null> {
  if (!env.googleServerKey) throw new GoogleError("not_configured", "GOOGLE_MAPS_SERVER_KEY is not set.", 503);
  const gk = "gc:" + address.trim().toLowerCase(); const hit = cache.get(gk) as { exp: number; v: any } | undefined;
  if (hit && hit.exp > Date.now()) return hit.v;
  await spend("geocode");
  const u = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${env.googleServerKey}`;
  const res = await fetch(u, { signal: AbortSignal.timeout(10_000) });
  const j: any = await res.json();
  if (j.status === "OVER_QUERY_LIMIT") throw new GoogleError("quota", "Geocoding quota exceeded", 429);
  if (j.status === "REQUEST_DENIED") throw new GoogleError("denied", `Geocoding denied: ${j.error_message ?? ""}`);
  const r = j.results?.[0];
  if (!r) return null;
  const cc = r.address_components?.find((c: any) => c.types.includes("country"))?.short_name;
  const out = { lat: r.geometry.location.lat, lng: r.geometry.location.lng, formatted: r.formatted_address, countryCode: cc };
  cache.set(gk, { exp: Date.now() + TTL, v: out });
  return out;
}

export async function fetchPhoto(name: string, maxPx = 600): Promise<{ buf: ArrayBuffer; type: string }> {
  if (!env.googleServerKey) throw new GoogleError("not_configured", "GOOGLE_MAPS_SERVER_KEY is not set.", 503);
  if (!photosEnabled()) throw new GoogleError("denied", "Google photos are switched off (GOOGLE_PHOTOS is not true) to protect your budget.", 403);
  await spend("photos");
  if (!/^places\/[\w-]+\/photos\/[\w-]+$/.test(name)) throw new GoogleError("bad_request", "Invalid photo name", 400);
  const res = await fetch(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=${maxPx}&key=${env.googleServerKey}`, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new GoogleError("upstream", `Photo fetch failed (${res.status})`);
  return { buf: await res.arrayBuffer(), type: res.headers.get("content-type") ?? "image/jpeg" };
}

// ---------- Routes API ----------
const MODE: Record<Mode, string> = { WALK: "WALK", DRIVE: "DRIVE", BICYCLE: "BICYCLE", TRANSIT: "TRANSIT" };
const wp = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
const secs = (d?: string) => (d ? parseInt(d.replace("s", ""), 10) : 0);

export type RouteLeg = { meters: number; seconds: number; polyline?: string; source: "google-routes" };

export async function computeRoute(from: LatLng, to: LatLng, mode: Mode, departAt?: Date): Promise<RouteLeg> {
  const body: any = { origin: wp(from), destination: wp(to), travelMode: MODE[mode] };
  // No TRAFFIC_AWARE routing: it moves the call to a pricier SKU tier.
  if (departAt && departAt.getTime() > Date.now() && (mode === "TRANSIT" || mode === "DRIVE")) {
    if (mode === "TRANSIT") body.departureTime = departAt.toISOString();
  }
  const key = `rt:${mode}:${from.lat.toFixed(5)},${from.lng.toFixed(5)}>${to.lat.toFixed(5)},${to.lng.toFixed(5)}`;
  const j = await gfetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    body, fieldMask: "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
  }, key, "routes");
  const r = j.routes?.[0];
  if (!r) throw new GoogleError("upstream", `No ${mode.toLowerCase()} route found between these points (mode may be unsupported here).`, 404);
  return { meters: r.distanceMeters ?? 0, seconds: secs(r.duration), polyline: r.polyline?.encodedPolyline, source: "google-routes" };
}

/** Route Matrix: returns [i][j] durations for all origin/destination pairs (<=25x25 elements per request). */
export async function routeMatrix(points: LatLng[], mode: Mode): Promise<(RouteLeg | null)[][]> {
  if (points.length > 10) throw new GoogleError("bad_request", "Route matrix limited to 10 points per request (cost control)", 400);
  const body: any = { origins: points.map((p) => ({ waypoint: wp(p) })), destinations: points.map((p) => ({ waypoint: wp(p) })), travelMode: MODE[mode] };
  const j = await gfetch("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
    body, fieldMask: "originIndex,destinationIndex,duration,distanceMeters,status,condition",
  }, undefined, "matrix_elements", points.length * points.length);
  const rows: any[] = Array.isArray(j) ? j : [];
  const m: (RouteLeg | null)[][] = points.map(() => points.map(() => null));
  for (const e of rows) {
    if (e.condition === "ROUTE_EXISTS" || e.duration) m[e.originIndex][e.destinationIndex] = { meters: e.distanceMeters ?? 0, seconds: secs(e.duration), source: "google-routes" };
  }
  return m;
}
