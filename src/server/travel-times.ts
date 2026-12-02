/**
 * Typical travel times for legs that have no duration yet. Always shown as estimates (≈).
 *   - with an AI key: the AI estimates them, one request per 12 legs (no web search needed), remembered
 *     in PriceCache for 30 days
 *   - without one (or when every key fails): worked out from the distance between the two places, found
 *     on OpenStreetMap, at a typical speed for the way of travelling. Free, rougher.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { MODE_LABEL, type TravelMode } from "@/lib/itinerary";
import { AllKeysFailed, ask } from "@/server/ai";
import { parseArray } from "@/server/prices";
import { distanceKm } from "@/lib/geo";
import { geocode, type GeoQuery, type Point } from "@/server/geo";

/** city = where the ride happens; cities = every city of that day (e.g. ["Nagoya", "Takayama"]) */
export type Leg = { from: string; to: string; mode: TravelMode; city: string; cities?: string[] };
export type LegTime = { minutes: number | null; note: string };

const BATCH = 12;
const DAYS = 30;
const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const key = (l: Leg) => ["v1", "time", l.mode, norm(l.from), norm(l.to), norm(l.city)].join("|");

function prompt(legs: Leg[]) {
  return [
    `Estimate the typical door-to-door travel time for each trip below, by the given way of travelling, in minutes.`,
    `Include a realistic allowance for walking to/from stations, waiting and changes for public transport. For "Walk", walking time. If two places are the same or you can't tell where they are, minutes null.`,
    ...legs.map((l, i) => `${i + 1}. ${MODE_LABEL[l.mode] ?? "Travel"} from "${l.from}" to "${l.to}"${l.city ? ` (around ${l.city})` : ""}`),
    `Reply with ONLY a JSON array, no markdown, one object per trip in the same order: [{"n": 1, "minutes": number | null, "note": "under 80 characters, e.g. which line"}]`,
  ].join("\n");
}

export async function estimateTimes(ai: unknown, legs: Leg[]): Promise<{ results: LegTime[]; requests: number; error?: string }> {
  const keys = legs.map(key);
  const rows = await db.priceCache.findMany({ where: { key: { in: [...new Set(keys)] } } }).catch(() => []);
  const now = Date.now();
  const hit = new Map<string, LegTime>(rows.filter((r: { updatedAt: Date }) => (now - r.updatedAt.getTime()) / 86_400_000 <= DAYS).map((r: { key: string; data: unknown }) => [r.key, r.data as LegTime]));
  const results: (LegTime | null)[] = keys.map((k) => hit.get(k) ?? null);
  const todo = [...new Map(keys.map((k, i) => [k, i] as const).filter(([, i]) => !results[i])).values()];

  let requests = 0, error: string | undefined;
  for (let n = 0; n < todo.length; n += BATCH) {
    const idx = todo.slice(n, n + BATCH);
    requests++;
    try {
      const a = await ask(ai, prompt(idx.map((i) => legs[i])), { otherModels: true, label: "travel times" });
      const parsed = parseArray(a.text);
      const fresh = idx.map((i, pos) => {
        const row = parsed.find((r) => Number(r.n) === pos + 1) ?? parsed[pos];
        const m = Number(row?.minutes);
        const r: LegTime = { minutes: Number.isFinite(m) && m > 0 && m < 60 * 48 ? Math.round(m) : null, note: String(row?.note ?? "").slice(0, 120) };
        results[i] = r;
        return [keys[i], r] as const;
      });
      await Promise.all(fresh.map(([k, r]) => db.priceCache.upsert({
        where: { key: k }, create: { key: k, found: r.minutes != null, data: r as unknown as Prisma.InputJsonValue }, update: { found: r.minutes != null, data: r as unknown as Prisma.InputJsonValue },
      }).catch(() => {})));
    } catch (e) {
      error = e instanceof AllKeysFailed ? e.reasons.at(-1) ?? e.message : e instanceof Error ? e.message : String(e);
      log("warn", "travel time estimate failed", { err: error });
      break;
    }
  }
  keys.forEach((k, i) => { if (!results[i]) results[i] = results[keys.indexOf(k)] ?? null; });
  return { results: results.map((r) => r ?? { minutes: null, note: "" }), requests, error };
}

/* ------------------------- free: from the distance ------------------------- */

/**
 * Typical door-to-door minutes for a straight-line distance. Roads and rails wind, so ground distance
 * is taken as 1.3x the straight line; each mode adds a fixed allowance for getting to the stop and
 * waiting. Rounded to 5 minutes. null when the two places are the same spot or it's a flight.
 */
export function minutesForDistance(km: number, mode: TravelMode): number | null {
  if (!Number.isFinite(km) || km < 0.1 || mode === "flight") return null;
  const road = km * 1.3;
  const t = (extra: number, kmh: number, dist = road) => extra + (dist / kmh) * 60;
  let m: number;
  switch (mode) {
    case "walk": m = t(0, 4.5); break;
    case "subway": m = t(8, 30); break;
    case "train": m = road <= 60 ? t(10, 40) : t(15, 70); break;
    case "shinkansen": m = t(15, 200, km * 1.15); break;
    case "bus": m = road <= 40 ? t(8, 20) : t(10, 55); break;
    case "car": case "taxi": m = road <= 40 ? t(5, 28) : t(5, 70); break;
    case "ferry": m = t(15, 30, km); break;
    case "cablecar": m = t(10, 12, km); break;
    default: m = road <= 60 ? t(10, 35) : t(15, 65);
  }
  return Math.max(5, Math.round(m / 5) * 5);
}

/** Where a ride starts and ends (OpenStreetMap), then the time from the distance. Same order as `legs`. */
export async function estimateByDistance(legs: Leg[], deadlineMs = 40_000): Promise<{ results: LegTime[]; error?: string }> {
  const deadline = Date.now() + deadlineMs;
  const where = (l: Leg) => { const cs = [...new Set([l.city, ...(l.cities ?? [])].map((c) => c.trim()).filter(Boolean))].slice(0, 3); return { city: cs[0] ?? "", alts: cs.slice(1) }; };
  // places of one day are looked up together (same-named places are told apart by the rest of that day)
  const groups = new Map<string, { qs: GeoQuery[]; idx: Map<string, number> }>();
  const ref = legs.map((l) => {
    const w = where(l);
    const gk = [w.city, ...w.alts].join("|").toLowerCase();
    const g = groups.get(gk) ?? groups.set(gk, { qs: [], idx: new Map() }).get(gk)!;
    const at = (q: string) => {
      const k = q.trim().toLowerCase();
      if (!g.idx.has(k)) { g.idx.set(k, g.qs.length); g.qs.push({ q: q.trim(), city: w.city, alts: w.alts }); }
      return g.idx.get(k)!;
    };
    return { gk, from: at(l.from), to: at(l.to) };
  });
  const found = new Map<string, ({ point: Point | null; pending: boolean })[]>();
  let pending = false;
  for (const [gk, g] of groups) {
    const left = deadline - Date.now();
    if (left < 1500) { pending = true; continue; }
    try { found.set(gk, await geocode(g.qs, undefined, { deadlineMs: left })); }
    catch (e) { log("warn", "travel time geocode failed", { err: String(e) }); pending = true; }
  }
  const results = ref.map(({ gk, from, to }, i) => {
    const r = found.get(gk);
    const a = r?.[from], b = r?.[to];
    if (!r || a?.pending || b?.pending) pending = true;
    if (!a?.point || !b?.point) return { minutes: null, note: "" };
    const km = distanceKm(a.point, b.point);
    return { minutes: minutesForDistance(km, legs[i].mode), note: `about ${km < 10 ? km.toFixed(1) : Math.round(km)} km apart` };
  });
  return { results, error: pending ? "Some places are still being found on the map. Press again in a minute to fill the rest." : undefined };
}
