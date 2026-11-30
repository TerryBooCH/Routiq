import { geoEnabled, placeDetails, textSearch, type GPlace } from "@/lib/osm";
import { isShortMapsLink, parseGoogleMapsUrl } from "@/lib/gmaps-url";
import { HttpError } from "@/lib/api";
import type { PlaceInput } from "./places";

/** Converts an OpenStreetMap place into the shape used to create a saved place. */
export function gToInput(g: GPlace): PlaceInput {
  return {
    name: g.name, lat: g.lat, lng: g.lng, address: g.address ?? null, googlePlaceId: g.googlePlaceId,
    gRating: g.rating ?? null, gReviewCount: g.reviewCount ?? null, gPriceLevel: g.priceLevel ?? null, gTypes: g.types,
    gOpeningHours: g.hours ?? undefined, timezone: g.timezone ?? null, countryCode: g.countryCode?.length === 2 ? g.countryCode : null,
    country: g.country ?? null, city: g.city ?? null, website: g.website ?? null, origin: "GOOGLE",
  };
}

/** SSRF-safe short-link resolution (plain HTTP redirects, no API): only follows redirects to Google Maps hosts, max 4 hops. */
async function resolveShort(url: string): Promise<string> {
  let cur = url;
  for (let i = 0; i < 4; i++) {
    const h = new URL(cur).hostname;
    if (!/(^|\.)(google\.[a-z.]+|goo\.gl|g\.co)$/i.test(h)) throw new HttpError(400, "Redirect left Google Maps domains");
    const res = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (compatible; Routiq)" } });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { cur = new URL(loc, cur).toString(); if (!isShortMapsLink(cur)) return cur; } else return cur;
  }
  throw new HttpError(400, "Too many redirects");
}

/**
 * Turns a pasted Google Maps link into a place draft WITHOUT any Google API: the link itself carries the name and
 * coordinates. If only a name is present, OpenStreetMap search is used to find coordinates.
 */
export async function draftFromUrl(raw: string): Promise<{ draft: PlaceInput; via: string; warnings: string[] }> {
  const warnings: string[] = [];
  let url = raw.trim();
  if (isShortMapsLink(url)) { try { url = await resolveShort(url); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, "Could not resolve the short link. Open it in a browser and paste the full URL."); } }
  const p = parseGoogleMapsUrl(url);
  if (!p) throw new HttpError(400, "That doesn't look like a Google Maps place URL");
  if (p.lat != null) return { draft: { name: p.name ?? `Pinned location ${p.lat.toFixed(4)}, ${p.lng!.toFixed(4)}`, lat: p.lat, lng: p.lng! }, via: "url", warnings };
  const q = p.name ?? p.query;
  if (q && geoEnabled()) {
    try {
      const [best] = await textSearch(q, { pageSize: 1 });
      if (best) { const d = await placeDetails(best.googlePlaceId).catch(() => best); return { draft: gToInput(d), via: "openstreetmap-search", warnings: ["Coordinates came from an OpenStreetMap name search — check it's the right place."] }; }
    } catch (e) { warnings.push("OpenStreetMap lookup failed (" + (e instanceof Error ? e.message : "error") + ")."); }
  }
  throw new HttpError(422, "The link has no coordinates and the name lookup found nothing. Enter the coordinates manually.", { warnings });
}
