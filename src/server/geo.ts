/**
 * Where places are (latitude / longitude), for the day maps and "how far is this food shop from my plans".
 *   1. OpenStreetMap Nominatim (free; at most 1 request a second, so calls queue up)
 *   2. Photon (komoot, OpenStreetMap data) when Nominatim finds nothing
 *   3. the AI's own knowledge for what's still missing, marked approx
 * Results must lie within ~60 km of the city (so "Castle" in Nagoya doesn't land in Osaka), and are
 * remembered in PriceCache: found for 180 days, not found for 7.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { distanceKm } from "@/lib/geo";
import { ask } from "@/server/ai";
import { parseArray } from "@/server/prices";

export type Point = { lat: number; lng: number; approx?: boolean; label?: string; importance?: number };
/** city = where to look first; alts = other cities on that day (e.g. a day trip from Nagoya to Gifu) */
export type GeoQuery = { q: string; city: string; alts?: string[] };

const UA = "Routiq/1.0 (personal trip planner; https://github.com/TerryBooCH/Routiq)";
const NOMINATIM = () => process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org";
const PHOTON = () => process.env.PHOTON_URL || "https://photon.komoot.io";
const FOUND_DAYS = 180, MISSING_DAYS = 7, MAX_KM = 60;

const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const key = (g: GeoQuery) => ["geo", "v2", norm(g.q), norm(g.city), ...(g.alts ?? []).map(norm)].join("|");

/** "Fushimi Inari (go early!) - 2h" -> "Fushimi Inari" */
export function cleanPlace(s: string): string {
  return s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/\s[-–—|]\s|[,;:]\s/)[0].replace(/^(visit|explore|see|go to|walk around|walk to|tour)\s+/i, "").replace(/\s+/g, " ").trim();
}

/* ------------------------- rate-limited requests ------------------------- */

let nominatimNext = 0;
async function slot(gapMs: number, get: () => number, set: (n: number) => void) {
  const now = Date.now();
  const at = Math.max(now, get());
  set(at + gapMs);
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}
let photonNext = 0;

async function nominatim(q: string, near?: Point): Promise<Point | null> {
  await slot(Number(process.env.NOMINATIM_GAP_MS ?? 1100), () => nominatimNext, (n) => (nominatimNext = n));
  const u = new URL("/search", NOMINATIM());
  u.searchParams.set("q", q); u.searchParams.set("format", "jsonv2"); u.searchParams.set("limit", "3"); u.searchParams.set("accept-language", "en");
  if (near) u.searchParams.set("viewbox", [near.lng - 0.4, near.lat + 0.4, near.lng + 0.4, near.lat - 0.4].join(","));
  const r = await fetch(u.toString(), { headers: { "user-agent": UA, referer: "https://routiq-9i17.onrender.com" }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`nominatim ${r.status}`);
  const j = await r.json() as { lat: string; lon: string; display_name?: string; importance?: number }[];
  const pts = j.map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), label: x.display_name?.split(",").slice(0, 3).join(","), importance: Number(x.importance ?? 0) }));
  // the best-known match near the city (Nominatim's importance), not just the first
  return pts.filter((p) => !near || distanceKm(p, near) <= MAX_KM).sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0))[0] ?? null;
}

async function photon(q: string, near?: Point): Promise<Point | null> {
  await slot(Number(process.env.PHOTON_GAP_MS ?? 250), () => photonNext, (n) => (photonNext = n));
  const u = new URL("/api/", PHOTON());
  u.searchParams.set("q", q); u.searchParams.set("limit", "3"); u.searchParams.set("lang", "en");
  if (near) { u.searchParams.set("lat", String(near.lat)); u.searchParams.set("lon", String(near.lng)); }
  const r = await fetch(u.toString(), { headers: { "user-agent": UA }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`photon ${r.status}`);
  const j = await r.json() as { features?: { geometry?: { coordinates?: [number, number] }; properties?: { name?: string; city?: string; country?: string } }[] };
  const pts = (j.features ?? []).flatMap((f) => {
    const c = f.geometry?.coordinates;
    return c ? [{ lat: c[1], lng: c[0], label: [f.properties?.name, f.properties?.city, f.properties?.country].filter(Boolean).join(", ") }] : [];
  });
  return pts.find((p) => !near || distanceKm(p, near) <= MAX_KM) ?? null;
}

/* --------------------------------- cache --------------------------------- */

async function fromCache(keys: string[]): Promise<Map<string, Point | null>> {
  const out = new Map<string, Point | null>();
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: [...new Set(keys)] } } });
    const now = Date.now();
    for (const r of rows as { key: string; found: boolean; data: unknown; updatedAt: Date }[]) {
      if ((now - r.updatedAt.getTime()) / 86_400_000 <= (r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, r.found ? (r.data as Point) : null);
    }
  } catch (e) { log("warn", "geo cache read failed", { err: String(e) }); }
  return out;
}
async function remember(k: string, p: Point | null) {
  const data = (p ?? {}) as unknown as Prisma.InputJsonValue;
  await db.priceCache.upsert({ where: { key: k }, create: { key: k, found: !!p, data }, update: { found: !!p, data } }).catch(() => {});
}

/** The middle of a city (used to keep place results nearby). */
export async function cityCentre(city: string): Promise<Point | null> {
  if (!city.trim()) return null;
  const k = ["geo", "v2", "", norm(city)].join("|");
  const hit = (await fromCache([k])).get(k);
  if (hit !== undefined) return hit;
  let p: Point | null = null;
  try { p = (await nominatim(city)) ?? (await photon(city)); } catch (e) { log("warn", "geocode city failed", { city, err: String(e) }); return null; }
  await remember(k, p);
  return p;
}

/**
 * Locate places (index-aligned results). Remembered ones answer at once; others take about a second each.
 * ai: the user's AI settings, for a last try at the places OpenStreetMap doesn't know (marked approx).
 */
export async function geocode(qs: GeoQuery[], ai?: unknown, opts: { deadlineMs?: number } = {}): Promise<(Point | null)[]> {
  const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
  const keys = qs.map(key);
  const hits = await fromCache(keys);
  const out: (Point | null | undefined)[] = keys.map((k) => hits.get(k));
  const centres = new Map<string, Point | null>();
  const missing: number[] = [];

  for (const [i, g] of qs.entries()) {
    if (out[i] !== undefined || keys.indexOf(keys[i]) !== i) continue;
    if (Date.now() > deadline) break; // the rest next time (the client asks again)
    const variants = [...new Set([cleanPlace(g.q), g.q.trim()].filter(Boolean))];
    let p: Point | null = null;
    try {
      // a day in two cities ("Osaka → Shiga"): look in each and keep the best-known match
      const cities = [...new Set([g.city, ...(g.alts ?? [])].map((c) => c.trim()))].slice(0, 3);
      const found: Point[] = [];
      for (const city of cities) {
        const cityKey = norm(city);
        if (!centres.has(cityKey)) centres.set(cityKey, await cityCentre(city));
        const near = centres.get(cityKey) ?? undefined;
        for (const v of variants) { const x = await nominatim(city ? `${v}, ${city}` : v, near); if (x) { found.push(x); break; } }
        if (Date.now() > deadline) break;
      }
      p = found.sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0))[0] ?? null;
      if (!p) for (const city of cities) {
        const near = centres.get(norm(city)) ?? undefined;
        for (const v of variants) { p = await photon(city ? `${v} ${city}` : v, near); if (p) break; }
        if (p) break;
      }
    } catch (e) {
      log("warn", "geocode failed", { q: g.q, err: String(e) });
      continue; // network trouble: not remembered, try again later
    }
    if (p) { const { importance: _i, ...pt } = p; void _i; out[i] = pt; await remember(keys[i], pt); } else missing.push(i);
  }

  // what OpenStreetMap doesn't know: ask the AI once for all of them (approximate)
  if (missing.length && ai !== undefined) {
    try {
      const a = await ask(ai, [
        `Give the latitude and longitude of each of these places. Only answer if you know where it is; otherwise null.`,
        ...missing.map((i, n) => `${n + 1}. ${qs[i].q}${qs[i].city ? `, in or near ${[qs[i].city, ...(qs[i].alts ?? [])].join(" / ")}` : ""}`),
        `Reply with ONLY a JSON array, one object per place in the same order: [{"n": 1, "lat": number | null, "lng": number | null}]`,
      ].join("\n"), { otherModels: true, label: "locate places" });
      const rows = parseArray(a.text);
      for (const [n, i] of missing.entries()) {
        const row = rows.find((r) => Number(r.n) === n + 1) ?? rows[n];
        const lat = Number(row?.lat), lng = Number(row?.lng);
        const nears = [qs[i].city, ...(qs[i].alts ?? [])].map((c) => centres.get(norm(c))).filter((x): x is Point => !!x);
        const p = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && row?.lat != null
          && (!nears.length || nears.some((n) => distanceKm({ lat, lng }, n) <= MAX_KM)) ? { lat, lng, approx: true } : null;
        out[i] = p; await remember(keys[i], p);
      }
    } catch (e) {
      log("warn", "AI locate failed", { err: e instanceof Error ? e.message : String(e) });
      for (const i of missing) { out[i] = null; await remember(keys[i], null); }
    }
  } else for (const i of missing) { out[i] = null; await remember(keys[i], null); }

  keys.forEach((k, i) => { if (out[i] === undefined) { const j = keys.indexOf(k); if (j !== i) out[i] = out[j]; } });
  return out.map((p) => (p === undefined ? null : p));
}

/** Like geocode, but says which ones weren't tried yet (out of time), so the client can ask again. */
export async function geocodeBatch(qs: GeoQuery[], ai?: unknown) {
  const keys = qs.map(key);
  const res = await geocode(qs, ai, { deadlineMs: 45_000 });
  const tried = await fromCache(keys);
  return res.map((p, i) => ({ point: p, pending: p === null && !tried.has(keys[i]) }));
}
