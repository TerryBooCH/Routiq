/** Distances and "good for lunch" hints. Safe for client and server. */

export type LatLng = { lat: number; lng: number };

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Walking minutes, allowing for streets not being straight lines (×1.3 at ~4.8 km/h). */
export const walkMinutes = (km: number) => Math.max(1, Math.round((km * 1.3 / 4.8) * 60));

export function fmtDistance(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round(km * 1000 / 50) * 50)} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** How you'd get there: "6 min walk", or "2.4 km away" when too far to walk. */
export function fmtNear(km: number): string {
  const m = walkMinutes(km);
  return m <= 25 ? `${m} min walk` : `${fmtDistance(km)} away`;
}

export type Meal = "breakfast" | "lunch" | "tea break" | "dinner" | "supper";
/** Which meal a time of day suits ("HH:MM"). */
export function mealAt(hm: string): Meal | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hm);
  if (!m) return null;
  const t = Number(m[1]) * 60 + Number(m[2]);
  if (t < 4 * 60) return "supper";
  if (t < 10 * 60 + 30) return "breakfast";
  if (t < 14 * 60 + 30) return "lunch";
  if (t < 17 * 60) return "tea break";
  if (t < 21 * 60 + 30) return "dinner";
  return "supper";
}

export const NEAR_KM = 1.5;
