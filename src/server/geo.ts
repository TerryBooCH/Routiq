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

/** "Fushimi Inari (go early!) - 2h" -> "Fushimi Inari" */
export function cleanPlace(s: string): string {
  return s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/\s[-–—|/]\s|[,;:]\s/)[0].replace(/^(visit|explore|see|go to|walk around|walk to|tour)\s+/i, "").replace(/\s+/g, " ").trim();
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

/** Raw Nominatim search with each result's address parts (rate limited like the rest). */
export type NominatimHit = { lat: string; lon: string; name?: string; addresstype?: string; importance?: number; address?: Record<string, string> };
export async function nominatimDetailed(q: string, limit = 5): Promise<NominatimHit[]> {
  await slot(Number(process.env.NOMINATIM_GAP_MS ?? 1100), () => nominatimNext, (n) => (nominatimNext = n));
  const u = new URL("/search", NOMINATIM());
  u.searchParams.set("q", q); u.searchParams.set("format", "jsonv2"); u.searchParams.set("limit", String(limit));
  u.searchParams.set("addressdetails", "1"); u.searchParams.set("accept-language", "en");
  const r = await fetch(u.toString(), { headers: { "user-agent": UA, referer: "https://routiq-9i17.onrender.com" }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`nominatim ${r.status}`);
  return await r.json() as NominatimHit[];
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

/* ----------------------- choosing among same-named places ----------------------- */

const median = (xs: number[]) => { const a = [...xs].sort((p, q) => p - q); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * For each place, which of its candidate positions to use (index into its list). A day's places are
 * normally in one area, so each place takes the candidate closest to where the day's other places are
 * (and `anchors`: places of that day already located), with a small bonus for well-known matches.
 */
export function chooseConsistent(cands: Point[][], anchors: { lat: number; lng: number }[] = []): number[] {
  const pick = cands.map(() => 0);
  const score = (c: Point, mid: { lat: number; lng: number } | null) => (mid ? distanceKm(c, mid) : 0) + (1 - Math.min(1, c.importance ?? 0)) * 3;
  for (let round = 0; round < 4; round++) {
    let changed = false;
    cands.forEach((cs, i) => {
      if (cs.length < 2) return;
      const others = [...cands.flatMap((o, j) => (j !== i && o.length ? [o[pick[j]]] : [])), ...anchors];
      if (others.length < 2) return; // nothing to compare with: keep the best-known match
      const mid = { lat: median(others.map((o) => o.lat)), lng: median(others.map((o) => o.lng)) };
      let best = pick[i];
      cs.forEach((c, k) => { if (score(c, mid) < score(cs[best], mid) - 0.01) best = k; });
      if (best !== pick[i]) { pick[i] = best; changed = true; }
    });
    if (!changed) break;
  }
  return pick;
}

async function nominatimAll(q: string, near?: Point): Promise<Point[]> {
  await slot(Number(process.env.NOMINATIM_GAP_MS ?? 1100), () => nominatimNext, (n) => (nominatimNext = n));
  const u = new URL("/search", NOMINATIM());
  u.searchParams.set("q", q); u.searchParams.set("format", "jsonv2"); u.searchParams.set("limit", "5"); u.searchParams.set("accept-language", "en");
  if (near) u.searchParams.set("viewbox", [near.lng - 0.4, near.lat + 0.4, near.lng + 0.4, near.lat - 0.4].join(","));
  const r = await fetch(u.toString(), { headers: { "user-agent": UA, referer: "https://routiq-9i17.onrender.com" }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`nominatim ${r.status}`);
  const j = await r.json() as { lat: string; lon: string; display_name?: string; importance?: number }[];
  return j.map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), label: x.display_name?.split(",").slice(0, 3).join(","), importance: Number(x.importance ?? 0) }))
    .filter((p) => !near || distanceKm(p, near) <= MAX_KM);
}

const ckey = (g: GeoQuery) => ["geo", "v3", norm(g.q), norm(g.city), ...(g.alts ?? []).map(norm)].join("|");
async function readCands(keys: string[]): Promise<Map<string, Point[]>> {
  const out = new Map<string, Point[]>();
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: [...new Set(keys)] } } });
    const now = Date.now();
    for (const r of rows as { key: string; found: boolean; data: unknown; updatedAt: Date }[]) {
      if ((now - r.updatedAt.getTime()) / 86_400_000 <= (r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, ((r.data as { cands?: Point[] })?.cands) ?? []);
    }
  } catch (e) { log("warn", "geo cache read failed", { err: String(e) }); }
  return out;
}
async function writeCands(k: string, cands: Point[]) {
  const data = { cands } as unknown as Prisma.InputJsonValue;
  await db.priceCache.upsert({ where: { key: k }, create: { key: k, found: cands.length > 0, data }, update: { found: cands.length > 0, data } }).catch(() => {});
}

/** Possible positions for one place: every match near each of the day's cities (OpenStreetMap). */
async function lookUp(g: GeoQuery, centres: Map<string, Point | null>): Promise<Point[]> {
  const variants = [...new Set([cleanPlace(g.q), g.q.trim()].filter(Boolean))];
  const cities = [...new Set([g.city, ...(g.alts ?? [])].map((c) => c.trim()))].slice(0, 3);
  const out: Point[] = [];
  const add = (p: Point) => { if (!out.some((o) => distanceKm(o, p) < 0.2)) out.push(p); };
  for (const city of cities) {
    if (!centres.has(norm(city))) centres.set(norm(city), await cityCentre(city));
    const near = centres.get(norm(city)) ?? undefined;
    for (const v of variants) { const xs = await nominatimAll(city ? `${v}, ${city}` : v, near); xs.forEach(add); if (xs.length) break; }
  }
  if (!out.length) for (const city of cities) {
    const near = centres.get(norm(city)) ?? undefined;
    for (const v of variants) { const p = await photon(city ? `${v} ${city}` : v, near); if (p) { add({ ...p, importance: 0 }); break; } }
    if (out.length) break;
  }
  return out.sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0)).slice(0, 6);
}

/**
 * Locate places (index-aligned results). Send one day's places together: where a name matches more than
 * one place, the matches that sit together with the rest of the day win. anchors: positions already
 * known for that day. ai: for a last try at places OpenStreetMap doesn't know (marked approx).
 * Remembered ones answer at once; new ones take about a second per city of the day.
 */
export async function geocode(qs: GeoQuery[], ai?: unknown, opts: { deadlineMs?: number; anchors?: { lat: number; lng: number }[] } = {}): Promise<{ point: Point | null; pending: boolean }[]> {
  const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
  const keys = qs.map(ckey);
  const cache = await readCands(keys);
  const cands: (Point[] | undefined)[] = keys.map((k) => cache.get(k));
  const centres = new Map<string, Point | null>();
  const missing: number[] = [];

  for (const [i, g] of qs.entries()) {
    if (cands[i] !== undefined || keys.indexOf(keys[i]) !== i) continue;
    if (Date.now() > deadline) break; // the rest next time (the client asks again)
    try {
      const cs = await lookUp(g, centres);
      if (cs.length) { cands[i] = cs; await writeCands(keys[i], cs); } else missing.push(i);
    } catch (e) {
      log("warn", "geocode failed", { q: g.q, err: String(e) }); // network trouble: not remembered, try again later
    }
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
        const ok = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && row?.lat != null
          && (!nears.length || nears.some((c) => distanceKm({ lat, lng }, c) <= MAX_KM));
        cands[i] = ok ? [{ lat, lng, approx: true, importance: 0 }] : [];
        await writeCands(keys[i], cands[i]!);
      }
    } catch (e) {
      log("warn", "AI locate failed", { err: e instanceof Error ? e.message : String(e) });
      for (const i of missing) { cands[i] = []; await writeCands(keys[i], []); }
    }
  } else for (const i of missing) { cands[i] = []; await writeCands(keys[i], []); }

  keys.forEach((k, i) => { if (cands[i] === undefined) { const j = keys.indexOf(k); if (j !== i) cands[i] = cands[j]; } });
  const known = cands.map((c) => c ?? []);
  const picks = chooseConsistent(known, opts.anchors);
  return known.map((cs, i) => {
    if (cands[i] === undefined) return { point: null, pending: true };
    const c = cs[picks[i]];
    return { point: c ? { lat: c.lat, lng: c.lng, ...(c.approx ? { approx: true } : {}), ...(c.label ? { label: c.label } : {}) } : null, pending: false };
  });
}

/** geocode for the API: results plus which ones weren't tried yet (out of time). */
export async function geocodeBatch(qs: GeoQuery[], ai?: unknown, anchors?: { lat: number; lng: number }[]) {
  return geocode(qs, ai, { deadlineMs: 45_000, anchors });
}

/** Every likely match for a name around the day's cities, best-known first (for "Wrong place?"). */
export async function candidates(g: GeoQuery): Promise<Point[]> {
  const cities = [...new Set([g.city, ...(g.alts ?? [])].map((c) => c.trim()))].slice(0, 3);
  const out: Point[] = [];
  const add = (p: Point) => { if (!out.some((o) => distanceKm(o, p) < 0.15)) out.push(p); };
  for (const city of cities.length ? cities : [""]) {
    const near = city ? (await cityCentre(city)) ?? undefined : undefined;
    try {
      await slot(Number(process.env.NOMINATIM_GAP_MS ?? 1100), () => nominatimNext, (n) => (nominatimNext = n));
      const u = new URL("/search", NOMINATIM());
      u.searchParams.set("q", city ? `${g.q}, ${city}` : g.q); u.searchParams.set("format", "jsonv2"); u.searchParams.set("limit", "8"); u.searchParams.set("accept-language", "en");
      if (near) u.searchParams.set("viewbox", [near.lng - 0.5, near.lat + 0.5, near.lng + 0.5, near.lat - 0.5].join(","));
      const r = await fetch(u.toString(), { headers: { "user-agent": UA, referer: "https://routiq-9i17.onrender.com" }, signal: AbortSignal.timeout(12_000) });
      if (r.ok) {
        const j = await r.json() as { lat: string; lon: string; display_name?: string; importance?: number }[];
        for (const x of j) {
          const p = { lat: Number(x.lat), lng: Number(x.lon), label: x.display_name?.split(",").slice(0, 4).join(",").trim(), importance: Number(x.importance ?? 0) };
          if (!near || distanceKm(p, near) <= MAX_KM * 1.5) add(p);
        }
      }
      if (out.length < 3) {
        const pp = await photon(city ? `${g.q} ${city}` : g.q, near);
        if (pp) add({ ...pp, importance: 0 });
      }
    } catch (e) { log("warn", "geo candidates failed", { q: g.q, err: String(e) }); }
  }
  return out.sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0)).slice(0, 8);
}
