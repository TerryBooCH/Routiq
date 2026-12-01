/**
 * Adult entry prices and opening days for places, looked up as cheaply and reliably as possible:
 *   1. AI with web search (if the user's keys allow it; a refusal is remembered until the daily reset)
 *   2. otherwise Wikivoyage listings (free) read by the AI with a normal request; places Wikivoyage
 *      doesn't list are answered from the AI's own knowledge and marked as estimates
 * Answers are remembered in PriceCache (shared): found prices 30 days, estimates 7, "not found" 3.
 * Many places in one city go in ONE request.
 */
import type { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { fareQuery, type FareQuery } from "@/lib/fare";
import { AiUnavailable, AllKeysFailed, ask, isQuotaFailure } from "@/server/ai";
import { secondsToDailyReset } from "@/server/ai/pool";
import { activeProvider, keysFor, parseAi, priorityFor } from "@/server/ai/settings";
import { describeListing, listingsFor, pageUrl } from "@/server/wikivoyage";

export type Source = { title: string; url: string };
export type PlaceInfo = { closedDays: number[]; closedRanges: { from: string; to: string }[]; hours: string };
/** where the answer came from: web search, a Wikivoyage listing, or the AI's own knowledge (= estimate) */
export type Origin = "web" | "wikivoyage" | "knowledge";
export type Found = { found: true; amount: number; currency: string; note: string; sources: Source[]; cached?: boolean; estimate?: boolean; origin?: Origin; info?: PlaceInfo };
export type NotFound = { found: false; note: string; searchUrl: string; cached?: boolean; info?: PlaceInfo };
export type PriceResult = Found | NotFound;
export type Lookup = FareQuery & { date?: string; currency?: string };

const FOUND_DAYS = 30, ESTIMATE_DAYS = 7, MISSING_DAYS = 3;
/** most places sent in one AI request */
export const BATCH = 8;
const V = "v2"; // bump when the stored shape changes (v2 adds opening info)

const norm = (s?: string) => (s ?? "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const cacheKey = (q: Lookup) =>
  q.kind === "ride"
    ? ["ride", norm(q.service || q.mode), norm(q.from), norm(q.to), norm(q.currency)].join("|")
    : [V, "entry", norm(q.place), norm(q.city), norm(q.currency)].join("|");
const searchUrlOf = (q: FareQuery) => `https://www.google.com/search?q=${encodeURIComponent(fareQuery(q))}`;

/* ------------------------------- cache ------------------------------- */

async function cached(keys: string[], opts: { skipEstimates?: boolean } = {}): Promise<Map<string, PriceResult>> {
  const out = new Map<string, PriceResult>();
  if (!keys.length) return out;
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: keys } } });
    const now = Date.now();
    for (const r of rows) {
      const data = r.data as unknown as PriceResult;
      const est = data.found && !!data.estimate;
      if (est && opts.skipEstimates) continue;
      const age = (now - r.updatedAt.getTime()) / 86_400_000;
      if (age <= (est ? ESTIMATE_DAYS : r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, { ...data, cached: true });
    }
  } catch (e) { log("warn", "price cache read failed", { err: String(e) }); }
  return out;
}

async function remember(entries: [string, PriceResult][]) {
  await Promise.all(entries.map(([key, r]) => {
    const data = r as unknown as Prisma.InputJsonValue;
    return db.priceCache.upsert({ where: { key }, create: { key, found: r.found, data }, update: { found: r.found, data } })
      .catch((e) => log("warn", "price cache write failed", { err: String(e) }));
  }));
}

/** Which of these saved prices were AI estimates (marks rows priced before estimates were flagged). */
export async function knownEstimates(items: { place: string; city: string; currency: string; amount: number }[]): Promise<boolean[]> {
  const v1 = items.map((i) => ["entry", norm(i.place), norm(i.city), norm(i.currency)].join("|"));
  const v2 = items.map((i) => cacheKey({ kind: "entry", place: i.place, city: i.city, currency: i.currency }));
  const rows = await db.priceCache.findMany({ where: { key: { in: [...v1, ...v2] } } }).catch(() => []);
  const byKey = new Map<string, PriceResult>(rows.map((r: { key: string; data: unknown }) => [r.key, r.data as PriceResult]));
  return items.map((it, n) => [v1[n], v2[n]].some((k) => { const d = byKey.get(k); return !!d && d.found && !!d.estimate && d.amount === it.amount; }));
}

/* ----------------------- web search: allowed? ------------------------ */

/** Key sets whose web search was refused (quota / billing), until Google's daily reset. */
const webRefused = new Map<string, number>();
const keySetId = (ai: unknown) => {
  const s = parseAi(ai); const p = activeProvider(s);
  return p ? createHash("sha256").update(`${p}:${[...priorityFor(s, p), ...keysFor(s, p)].join(",")}`).digest("hex").slice(0, 16) : "";
};
export const webSearchRefused = (ai: unknown) => (webRefused.get(keySetId(ai)) ?? 0) > Date.now();
export const clearWebRefused = (ai: unknown) => { webRefused.delete(keySetId(ai)); };
/** tests only */
export const _resetWebRefused = () => webRefused.clear();

/* ------------------------------- prompts ------------------------------ */

const ADULT = "ONE ADULT (not child, not senior, no discount pass, no rail pass)";

function singleRidePrompt(q: Lookup) {
  return [
    `Search the web and find the current price for ${ADULT} for a ${q.mode || "public transport"} trip from "${q.from}" to "${q.to}"${q.service ? ` on "${q.service}"` : ""}${q.city ? ` (near ${q.city})` : ""}${q.date ? ` around ${q.date}` : ""}. Use the standard / cheapest regular adult ticket.`,
    `Give the amount in ${q.currency || "the local currency"}. Reply with ONLY a JSON object: {"found": true|false, "amount": number, "currency": "code or symbol", "note": "under 120 characters"}.`,
  ].join("\n");
}

const ANSWER = (grounded: boolean) => [
  `Reply with ONLY a JSON array, no markdown, one object per place in the same order:`,
  `[{"n": 1, "found": true|false, "amount": number, "currency": "code or symbol", "note": "under 100 characters: which ticket"${grounded ? `, "source": "wikivoyage" | "knowledge"` : `, "source": "URL of the page with the price, or empty"`}, "closedDays": ["Mon"], "closedDates": [{"from": "12-29", "to": "01-01"}], "hours": "9:00–17:00"}]`,
  `closedDays: weekdays it is normally closed, as Sun Mon Tue Wed Thu Fri Sat; [] if open every day or unknown. closedDates: yearly closures (e.g. New Year) as MM-DD ranges; [] if none or unknown. hours: usual opening hours, short; "" if unknown.`,
  `Free entry (parks, shrines, streets, markets, viewpoints) is amount 0 with found true. If an item isn't a place you pay to enter (e.g. "lunch", "check in", "shopping"), give found false (still give opening info if it is a place).`,
].join("\n");

function webPrompt(places: string[], city: string, currency: string) {
  return [
    `Search the web. For each of these places${city ? ` in or near ${city}` : ""}, find the current general admission price for ${ADULT}, and its usual opening hours and closing days:`,
    ...places.map((p, i) => `${i + 1}. ${p}`),
    `Give amounts in ${currency || "the local currency"}; if a source uses another currency, convert at a current rate and say so in the note.`,
    ANSWER(false),
  ].join("\n");
}

function groundedPrompt(places: string[], listings: string[][], city: string, currency: string) {
  return [
    `For each of these places${city ? ` in or near ${city}` : ""}, give the general admission price for ${ADULT}, and its usual opening hours and closing days.`,
    `Where a Wikivoyage listing is given under a place and it has the information, use it and set source "wikivoyage". Otherwise answer from what you know, only if you are fairly confident, and set source "knowledge"; if not confident, found false.`,
    ...places.map((p, i) => [`${i + 1}. ${p}`, ...listings[i].map((l) => `   Wikivoyage: ${l}`)].join("\n")),
    `Give amounts in ${currency || "the local currency"}; if the price is in another currency, convert at a recent rate and say so in the note.`,
    ANSWER(true),
  ].join("\n");
}

/* ------------------------------- parsing ------------------------------ */

const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, "")));
const DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function parseInfo(row: Record<string, unknown> | undefined): PlaceInfo {
  const days = Array.isArray(row?.closedDays) ? (row!.closedDays as unknown[]) : [];
  const closedDays = [...new Set(days.map((d) => (typeof d === "number" ? d : DAY.indexOf(String(d).trim().slice(0, 3).toLowerCase()))).filter((d) => d >= 0 && d <= 6))].sort();
  const ranges = Array.isArray(row?.closedDates) ? (row!.closedDates as unknown[]) : [];
  const md = (v: unknown) => { const m = String(v ?? "").match(/^(\d{1,2})-(\d{1,2})$/); return m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31 ? `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null; };
  const closedRanges = ranges.flatMap((r) => { const o = r as { from?: unknown; to?: unknown }; const f = md(o?.from), t = md(o?.to ?? o?.from); return f && t ? [{ from: f, to: t }] : []; }).slice(0, 8);
  return { closedDays: closedDays.length === 7 ? [] : closedDays, closedRanges, hours: String(row?.hours ?? "").trim().slice(0, 160) };
}

function parseObject(text: string): { found: boolean; amount: number; currency: string; note: string } | null {
  for (const b of (text.match(/\{[^{}]*\}/g) ?? []).reverse()) {
    try {
      const j = JSON.parse(b);
      if (!("found" in j) && !("amount" in j)) continue;
      return { found: j.found !== false && j.found !== "false", amount: num(j.amount), currency: String(j.currency ?? ""), note: String(j.note ?? "") };
    } catch { /* next */ }
  }
  return null;
}

type Row = Record<string, unknown>;
export function parseArray(text: string): Row[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { const j = JSON.parse(m[0]); if (Array.isArray(j)) return j; } catch { /* fall through */ } }
  // objects one by one (one level of nesting for closedDates)
  return (text.match(/\{(?:[^{}]|\{[^{}]*\})*\}/g) ?? []).flatMap((b) => { try { return [JSON.parse(b)]; } catch { return []; } });
}

function failure(e: unknown): string {
  if (e instanceof AllKeysFailed) return e.reasons.at(-1) ?? e.message;
  return e instanceof Error ? e.message : String(e);
}

/* ------------------------------- lookups ------------------------------ */

type Batch = { rows: Row[]; origin: "web" | "grounded"; sources: Source[]; pages: string[][] };

/** One AI request for a city's places: web search if allowed, else Wikivoyage + the AI's knowledge. */
async function askBatch(ai: unknown, places: string[], city: string, currency: string): Promise<Batch> {
  if (!webSearchRefused(ai)) {
    try {
      const a = await ask(ai, webPrompt(places, city, currency), { search: true, otherModels: true, label: "price lookup" });
      return { rows: parseArray(a.text), origin: "web", sources: a.sources, pages: [] };
    } catch (e) {
      if (!isQuotaFailure(e)) throw e;
      webRefused.set(keySetId(ai), Date.now() + secondsToDailyReset() * 1000);
      log("warn", "price lookup: web search refused on every key until the daily reset; using Wikivoyage + AI", { err: failure(e).slice(0, 200) });
    }
  }
  const found = await listingsFor(places, city);
  const a = await ask(ai, groundedPrompt(places, found.map((ls) => ls.map(describeListing)), city, currency), { otherModels: true, label: "price lookup (wikivoyage)" });
  log("info", "price lookup via wikivoyage", { places: places.length, withListing: found.filter((l) => l.length).length });
  return { rows: parseArray(a.text), origin: "grounded", sources: [], pages: found.map((ls) => [...new Set(ls.map((l) => l.page))]) };
}

function toResult(row: Row | undefined, b: Batch, pos: number, q: Lookup): PriceResult {
  const info = parseInfo(row);
  const amount = num(row?.amount);
  const found = !!row && row.found !== false && row.found !== "false" && Number.isFinite(amount) && amount >= 0;
  const note = String(row?.note ?? "");
  if (!found) return { found: false, note: note || "Couldn't find a reliable adult price.", searchUrl: searchUrlOf(q), info };
  let origin: Origin = "web", sources: Source[] = [];
  if (b.origin === "web") {
    sources = typeof row!.source === "string" && /^https?:\/\//.test(row!.source) ? [{ title: "", url: row!.source }] : b.sources.slice(0, 1);
  } else {
    origin = String(row!.source ?? "").toLowerCase().startsWith("wiki") && b.pages[pos]?.length ? "wikivoyage" : "knowledge";
    if (origin === "wikivoyage") sources = b.pages[pos].slice(0, 1).map((t) => ({ title: `Wikivoyage: ${t}`, url: pageUrl(t) }));
  }
  const estimate = origin === "knowledge";
  return {
    found: true, amount: Math.round(amount * 100) / 100, currency: String(row!.currency ?? ""),
    note: (estimate ? `Estimate, not checked online${note ? `: ${note}` : ""}` : note).slice(0, 160),
    sources, origin, info, ...(estimate ? { estimate: true } : {}),
  };
}

/**
 * Entry prices + opening info for many places. Remembered ones come from the cache (recheck: estimates
 * are looked up again); the rest are asked BATCH at a time per city, one request each.
 */
export async function lookupEntries(ai: unknown, places: { place: string; city: string }[], currency: string, opts: { recheck?: boolean } = {}): Promise<{ results: PriceResult[]; requests: number; cached: number }> {
  const qs: Lookup[] = places.map((p) => ({ kind: "entry", place: p.place.trim(), city: p.city.trim(), currency }));
  const keys = qs.map(cacheKey);
  const hits = await cached([...new Set(keys)], { skipEstimates: opts.recheck });
  const results: (PriceResult | null)[] = keys.map((k) => hits.get(k) ?? null);

  const byCity = new Map<string, number[]>();
  const firstOf = new Map<string, number>();
  keys.forEach((k, i) => {
    if (results[i] || firstOf.has(k)) return;
    firstOf.set(k, i);
    const c = norm(qs[i].city);
    byCity.set(c, [...(byCity.get(c) ?? []), i]);
  });
  const batches = [...byCity.values()].flatMap((idx) => Array.from({ length: Math.ceil(idx.length / BATCH) }, (_, n) => idx.slice(n * BATCH, n * BATCH + BATCH)));

  let requests = 0;
  const fresh: [string, PriceResult][] = [];
  for (const idx of batches) {
    requests++;
    let b: Batch;
    try {
      b = await askBatch(ai, idx.map((i) => qs[i].place!), qs[idx[0]].city ?? "", currency);
    } catch (e) {
      const note = e instanceof AiUnavailable ? "no-key" : `Price search failed: ${failure(e)}`.slice(0, 200);
      if (!(e instanceof AiUnavailable)) log("warn", "price batch failed", { err: failure(e), places: idx.length });
      idx.forEach((i) => (results[i] = { found: false, note, searchUrl: searchUrlOf(qs[i]) })); // not remembered: retry later
      continue;
    }
    idx.forEach((i, pos) => {
      const row = b.rows.find((r) => Number(r.n) === pos + 1) ?? b.rows[pos];
      const r = toResult(row, b, pos, qs[i]);
      results[i] = r;
      fresh.push([keys[i], r]);
    });
  }
  await remember(fresh);
  keys.forEach((k, i) => { if (!results[i]) results[i] = results[firstOf.get(k)!]; });
  return { results: results as PriceResult[], requests, cached: keys.filter((k) => hits.has(k)).length };
}

/** One place (the search button on a row) or one ride. */
export async function lookupOne(ai: unknown, q: Lookup): Promise<PriceResult> {
  if (q.kind === "entry") {
    const r = await lookupEntries(ai, [{ place: q.place ?? "", city: q.city ?? "" }], q.currency ?? "");
    return r.results[0];
  }
  const key = cacheKey(q);
  const hit = (await cached([key])).get(key);
  if (hit) return hit;
  const searchUrl = searchUrlOf(q);
  try {
    const a = await ask(ai, singleRidePrompt(q), { search: true, otherModels: true, label: "fare lookup" });
    const p = parseObject(a.text);
    const r: PriceResult = p && p.found && p.amount >= 0 && Number.isFinite(p.amount)
      ? { found: true, amount: Math.round(p.amount * 100) / 100, currency: p.currency, note: p.note.slice(0, 160), sources: a.sources.slice(0, 4) }
      : { found: false, note: p?.note || "Couldn't find a reliable adult fare.", searchUrl };
    await remember([[key, r]]);
    return r;
  } catch (e) {
    if (e instanceof AiUnavailable) return { found: false, note: "no-key", searchUrl };
    return { found: false, note: `Price search failed: ${failure(e)}`.slice(0, 200), searchUrl };
  }
}
