export type ParsedMapsUrl = {
  placeId?: string; name?: string; lat?: number; lng?: number; query?: string; needsResolve?: boolean;
};

const SHORT_HOSTS = ["maps.app.goo.gl", "goo.gl", "g.co"];
const isGoogleHost = (h: string) => /(^|\.)google\.[a-z.]+$/i.test(h);

export function isShortMapsLink(raw: string) {
  try { const u = new URL(raw); return SHORT_HOSTS.includes(u.hostname) && (u.hostname !== "goo.gl" || u.pathname.startsWith("/maps")); } catch { return false; }
}

/** Parses the many shapes of Google Maps URLs. Pure function (no network). */
export function parseGoogleMapsUrl(raw: string): ParsedMapsUrl | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (isShortMapsLink(raw)) return { needsResolve: true };
  if (!isGoogleHost(u.hostname)) return null;
  const out: ParsedMapsUrl = {};
  const full = decodeURIComponent(u.pathname + u.search + u.hash).replace(/\+/g, " ");

  // precise pin: !3d<lat>!4d<lng> (the place pin, preferred over viewport @lat,lng)
  const pin = full.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pin) { out.lat = Number(pin[1]); out.lng = Number(pin[2]); }
  const at = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (out.lat == null && at) { out.lat = Number(at[1]); out.lng = Number(at[2]); }

  const place = u.pathname.match(/\/maps\/place\/([^/@]+)/);
  if (place) out.name = decodeURIComponent(place[1]).replace(/\+/g, " ").trim();

  const pid = u.searchParams.get("query_place_id") || u.searchParams.get("place_id") || u.searchParams.get("destination_place_id");
  if (pid) out.placeId = pid;
  const ftidPid = full.match(/!1s(ChIJ[\w-]+)/);
  if (!out.placeId && ftidPid) out.placeId = ftidPid[1];

  const q = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("destination");
  if (q) {
    const coord = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coord) { if (out.lat == null) { out.lat = Number(coord[1]); out.lng = Number(coord[2]); } }
    else { out.query = q; if (!out.name) out.name = q; }
  }
  if (out.lat != null && (Math.abs(out.lat) > 90 || Math.abs(out.lng!) > 180)) return null;
  if (out.lat == null && !out.placeId && !out.name) return null;
  return out;
}

/** Plain "lat, lng" strings (also accepts a trailing/leading label-less pair). */
export function parseCoordinates(s: string): { lat: number; lng: number } | null {
  const m = s.trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function mapsDirectionsUrl(p: { lat: number; lng: number; googlePlaceId?: string | null; name?: string }) {
  const base = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
  return p.googlePlaceId ? `${base}&destination_place_id=${encodeURIComponent(p.googlePlaceId)}` : base;
}
export function mapsPlaceUrl(p: { lat: number; lng: number; googlePlaceId?: string | null; name?: string }) {
  const q = encodeURIComponent(p.name ?? `${p.lat},${p.lng}`);
  return p.googlePlaceId
    ? `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=${encodeURIComponent(p.googlePlaceId)}`
    : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}
