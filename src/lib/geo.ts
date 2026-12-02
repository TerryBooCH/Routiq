/** Distance between two points. Safe for client and server. */

export type LatLng = { lat: number; lng: number };

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const median = (xs: number[]) => { const a = [...xs].sort((p, q) => p - q); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * Places that are probably located wrongly: far (default 20 km) from the middle of the day's other
 * places. Needs at least 2 other places to compare with. Returns their ids.
 */
export function outliers(points: { id: string; lat: number; lng: number }[], km = 20): Set<string> {
  const out = new Set<string>();
  if (points.length < 3) return out;
  for (const p of points) {
    const others = points.filter((o) => o.id !== p.id);
    const mid = { lat: median(others.map((o) => o.lat)), lng: median(others.map((o) => o.lng)) };
    // the others must agree among themselves, or there's no "middle" to compare with
    const spread = median(others.map((o) => distanceKm(o, mid)));
    if (distanceKm(p, mid) > Math.max(km, spread * 4)) out.add(p.id);
  }
  return out;
}

/** A position from a pasted Google Maps (or other map) link, or "35.01, 135.85". */
export function parseMapsLink(s: string): LatLng | null {
  const t = decodeURIComponent(s.trim());
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/];
  for (const re of pats) {
    const m = re.exec(t);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}
