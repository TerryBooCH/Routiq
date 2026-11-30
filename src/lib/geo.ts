export type LatLng = { lat: number; lng: number };
export type Mode = "WALK" | "DRIVE" | "BICYCLE" | "TRANSIT";

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Average door-to-door speeds used ONLY when a routing provider is unavailable. Always labelled "estimate".
const SPEED_KMH: Record<Mode, number> = { WALK: 4.8, BICYCLE: 14, DRIVE: 28, TRANSIT: 20 };
const DETOUR: Record<Mode, number> = { WALK: 1.3, BICYCLE: 1.3, DRIVE: 1.4, TRANSIT: 1.4 };
const OVERHEAD_MIN: Record<Mode, number> = { WALK: 0, BICYCLE: 1, DRIVE: 3, TRANSIT: 8 };

export function estimateTravel(a: LatLng, b: LatLng, mode: Mode) {
  const meters = Math.round(haversineMeters(a, b) * DETOUR[mode]);
  const minutes = Math.max(1, Math.round((meters / 1000 / SPEED_KMH[mode]) * 60 + (meters > 150 ? OVERHEAD_MIN[mode] : 0)));
  return { meters, minutes, source: "haversine-estimate" as const };
}

export function bearingCluster<T extends LatLng>(points: T[], thresholdMeters: number): T[][] {
  // simple single-linkage clustering for "geographical clustering" display / grouping
  const clusters: T[][] = [];
  for (const p of points) {
    const hit = clusters.find((c) => c.some((q) => haversineMeters(p, q) <= thresholdMeters));
    if (hit) hit.push(p); else clusters.push([p]);
  }
  return clusters;
}

export const COUNTRY_TZ_FALLBACK: Record<string, string> = {
  SG: "Asia/Singapore", JP: "Asia/Tokyo", IN: "Asia/Kolkata", AU: "Australia/Sydney", GB: "Europe/London",
  US: "America/New_York", FR: "Europe/Paris", DE: "Europe/Berlin", TH: "Asia/Bangkok", MY: "Asia/Kuala_Lumpur",
  ID: "Asia/Jakarta", KR: "Asia/Seoul", IT: "Europe/Rome", ES: "Europe/Madrid", NZ: "Pacific/Auckland",
};
