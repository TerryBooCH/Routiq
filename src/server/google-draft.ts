import { googleConfigured, placeDetails, textSearch, type GPlace } from "@/lib/google";
import { isShortMapsLink, parseGoogleMapsUrl } from "@/lib/gmaps-url";
import { HttpError } from "@/lib/api";
import type { PlaceInput } from "./places";

export function gToInput(g: GPlace): PlaceInput {
  return {
    name: g.name, lat: g.lat, lng: g.lng, address: g.address ?? null, googlePlaceId: g.googlePlaceId,
    gRating: g.rating ?? null, gReviewCount: g.reviewCount ?? null, gPriceLevel: g.priceLevel ?? null, gTypes: g.types,
    gOpeningHours: g.hours ?? undefined, timezone: g.timezone ?? null, countryCode: g.countryCode?.length === 2 ? g.countryCode : null,
    country: g.country ?? null, city: g.city ?? null, website: g.website ?? null, origin: "GOOGLE",
  };
}

/** SSRF-safe short-link resolution: only follows redirects to Google hosts, max 4 hops. */
async function resolveShort(url: string): Promise<string> {
  let cur = url;
  for (let i = 0; i < 4; i++) {
    const h = new URL(cur).hostname;
    if (!/(^|\.)(google\.[a-z.]+|goo\.gl|g\.co)$/i.test(h)) throw new HttpError(400, "Redirect left Google domains");
    const res = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (compatible; Routiq)" } });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { cur = new URL(loc, cur).toString(); if (!isShortMapsLink(cur)) return cur; } else return cur;
  }
  throw new HttpError(400, "Too many redirects");
}

export async function draftFromUrl(raw: string): Promise<{ draft: PlaceInput; via: string; warnings: string[] }> {
  const warnings: string[] = [];
  let url = raw.trim();
  if (isShortMapsLink(url)) { try { url = await resolveShort(url); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, "Could not resolve the short link. Open it in a browser and paste the full URL."); } }
  const p = parseGoogleMapsUrl(url);
  if (!p) throw new HttpError(400, "That doesn't look like a Google Maps place URL");
  if (googleConfigured()) {
    try {
      if (p.placeId) return { draft: gToInput(await placeDetails(p.placeId)), via: "google-place-id", warnings };
      const q = p.name ?? p.query;
      if (q) {
        const res = await textSearch(q, p.lat != null ? { center: { lat: p.lat, lng: p.lng! }, radiusM: 500 } : {});
        const best = res.find((r) => p.lat == null || Math.hypot(r.lat - p.lat, r.lng - p.lng!) < 0.01) ?? (p.lat == null ? res[0] : undefined);
        if (best) return { draft: gToInput(best), via: "google-text-search", warnings };
      }
    } catch (e) { warnings.push("Google lookup failed (" + (e instanceof Error ? e.message : "error") + "); using values parsed from the URL only."); }
  } else warnings.push("Google server key not configured; using only what the URL contains.");
  if (p.lat == null) throw new HttpError(422, "The URL has no coordinates and Google lookup is unavailable. Enter the coordinates manually.", { warnings });
  return { draft: { name: p.name ?? `Pinned location ${p.lat.toFixed(4)}, ${p.lng!.toFixed(4)}`, lat: p.lat, lng: p.lng!, googlePlaceId: p.placeId ?? null }, via: "url", warnings };
}
