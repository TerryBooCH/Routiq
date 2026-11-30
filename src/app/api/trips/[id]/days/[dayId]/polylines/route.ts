import { route } from "@/lib/api";
import { loadDay } from "@/server/trips";
import { computeRoute, googleConfigured } from "@/lib/google";
import type { Mode } from "@/lib/geo";

// Road/transit geometry for the map. Only available when Google Routes is configured; the UI falls back to straight connectors.
export const GET = route<{ id: string; dayId: string }>(async ({ user, params }) => {
  const { day } = await loadDay(user.id, params.id, params.dayId);
  if (!googleConfigured()) return { available: false, legs: [] };
  const legs: { toStopId: string; mode: string; polyline: string | null }[] = [];
  for (let i = 1; i < day.stops.length; i++) {
    const a = day.stops[i - 1].place, b = day.stops[i].place;
    if (!a || !b) { legs.push({ toStopId: day.stops[i].id, mode: day.stops[i].travelMode, polyline: null }); continue; }
    try { const r = await computeRoute(a, b, day.stops[i].travelMode as Mode); legs.push({ toStopId: day.stops[i].id, mode: day.stops[i].travelMode, polyline: r.polyline ?? null }); }
    catch { legs.push({ toStopId: day.stops[i].id, mode: day.stops[i].travelMode, polyline: null }); }
  }
  return { available: true, legs };
});
