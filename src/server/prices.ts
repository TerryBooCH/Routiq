/**
 * Adult entry prices / fares, looked up with the AI from Settings > AI, as cheaply as possible:
 *   - remembered in PriceCache (shared): found prices for 30 days, "not found" for 3 days
 *   - many places in one city go in ONE request (lookupEntries), not one request per place
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { fareQuery, type FareQuery } from "@/lib/fare";
import { AiUnavailable, AllKeysFailed, ask, isQuotaFailure } from "@/server/ai";

export type Source = { title: string; url: string };
/** estimate: web search wasn't available (quota / billing), so this is the AI's own knowledge, not checked online */
export type Found = { found: true; amount: number; currency: string; note: string; sources: Source[]; cached?: boolean; estimate?: boolean };
export type NotFound = { found: false; note: string; searchUrl: string; cached?: boolean };
export type PriceResult = Found | NotFound;
export type Lookup = FareQuery & { date?: string; currency?: string };

const FOUND_DAYS = 30;
const MISSING_DAYS = 3;
const ESTIMATE_DAYS = 7;
/** most places sent in one AI request */
export const BATCH = 8;

const norm = (s?: string) => (s ?? "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const cacheKey = (q: Lookup) =>
  q.kind === "ride"
    ? ["ride", norm(q.service || q.mode), norm(q.from), norm(q.to), norm(q.currency)].join("|")
    : ["entry", norm(q.place), norm(q.city), norm(q.currency)].join("|");
const searchUrlOf = (q: FareQuery) => `https://www.google.com/search?q=${encodeURIComponent(fareQuery(q))}`;

/* ------------------------------- cache ------------------------------- */

async function cached(keys: string[]): Promise<Map<string, PriceResult>> {
  const out = new Map<string, PriceResult>();
  if (!keys.length) return out;
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: keys } } });
    const now = Date.now();
    for (const r of rows) {
      const age = (now - r.updatedAt.getTime()) / 86_400_000;
      const est = !!(r.data as { estimate?: boolean } | null)?.estimate;
      if (age <= (est ? ESTIMATE_DAYS : r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, { ...(r.data as unknown as PriceResult), cached: true });
    }
  } catch (e) { log("warn", "price cache read failed", { err: String(e) }); }
  return out;
}

async function remember(entries: [string, PriceResult][]) {
  await Promise.all(entries.map(([key, r]) => db.priceCache.upsert({
    where: { key }, create: { key, found: r.found, data: r as unknown as Prisma.InputJsonValue }, update: { found: r.found, data: r as unknown as Prisma.InputJsonValue },
  }).catch((e) => log("warn", "price cache write failed", { err: String(e) }))));
}

/* ------------------------------- prompts ------------------------------ */

const ADULT = "ONE ADULT (not child, not senior, no discount pass, no rail pass)";

function singlePrompt(q: Lookup) {
  const cur = q.currency || "the local currency";
  return [
    `Search the web and find the current price for ${ADULT} for:`,
    q.kind === "ride"
      ? `a ${q.mode || "public transport"} trip from "${q.from}" to "${q.to}"${q.service ? ` on "${q.service}"` : ""}${q.city ? ` (near ${q.city})` : ""}${q.date ? ` around ${q.date}` : ""}. If there are several classes, use the standard / cheapest reserved-or-unreserved regular adult ticket.`
      : `general adult admission to "${q.place}"${q.city ? ` in ${q.city}` : ""}${q.date ? ` around ${q.date}` : ""}. If entry is free, the amount is 0.`,
    `Give the amount in ${cur}. If the source quotes a different currency, convert at a current rate and say so in the note.`,
    `Reply with ONLY a JSON object, no markdown: {"found": true|false, "amount": number, "currency": "code or symbol", "note": "under 120 characters: which ticket this is"}.`,
    `If you cannot find a reliable price, reply {"found": false, "amount": 0, "currency": "", "note": "why"}.`,
  ].join("\n");
}

function batchPrompt(places: string[], city: string, currency: string) {
  return [
    `Search the web and find the current general admission price for ${ADULT} at each of these places${city ? ` in or near ${city}` : ""}:`,
    ...places.map((p, i) => `${i + 1}. ${p}`),
    `Give amounts in ${currency || "the local currency"}; if a source uses another currency, convert at a current rate and say so in the note.`,
    `Free entry (parks, shrines, streets, markets, viewpoints you just walk to) is amount 0 with found true.`,
    `If an item isn't a place you pay to enter (e.g. "lunch", "check in", "shopping") or you can't find a reliable price, give found false.`,
    `Reply with ONLY a JSON array, no markdown, one object per place in the same order:`,
    `[{"n": 1, "found": true|false, "amount": number, "currency": "code or symbol", "note": "under 100 characters: which ticket", "source": "URL of the page with the price, or empty"}]`,
  ].join("\n");
}

/* ------------------------------- parsing ------------------------------ */

const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, "")));

function parseObject(text: string): { found: boolean; amount: number; currency: string; note: string } | null {
  // the model sometimes wraps the JSON in ```json fences or adds a sentence; take the last {...} that parses
  for (const b of (text.match(/\{[^{}]*\}/g) ?? []).reverse()) {
    try {
      const j = JSON.parse(b);
      if (!("found" in j) && !("amount" in j)) continue;
      return { found: j.found !== false && j.found !== "false", amount: num(j.amount), currency: String(j.currency ?? ""), note: String(j.note ?? "") };
    } catch { /* next */ }
  }
  return null;
}

type BatchRow = { n?: number; found?: unknown; amount?: unknown; currency?: unknown; note?: unknown; source?: unknown };
function parseArray(text: string): BatchRow[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { const j = JSON.parse(m[0]); if (Array.isArray(j)) return j; } catch { /* fall through */ } }
  // fall back to the separate objects
  return (text.match(/\{[^{}]*\}/g) ?? []).flatMap((b) => { try { return [JSON.parse(b)]; } catch { return []; } });
}

const OFFLINE = (prompt: string) => prompt
  .replace(/^Search the web and find/, "Without browsing, from what you know, give")
  + "\nYou cannot browse right now: only answer found true if you are fairly confident of the usual adult price; otherwise found false.";

/**
 * Web search first, on any model with quota left. If every key is out of quota / not allowed web search
 * (free-tier Gemini keys often can't use it), ask without web search and mark the answer as an estimate.
 */
async function askPrice(ai: unknown, prompt: string): Promise<{ text: string; sources: Source[]; estimate: boolean }> {
  try {
    const a = await ask(ai, prompt, { search: true, otherModels: true, label: "price lookup" });
    return { ...a, estimate: false };
  } catch (e) {
    if (!isQuotaFailure(e)) throw e;
    log("warn", "price lookup: web search unavailable on every key, using AI estimates", { err: failure(e).slice(0, 200) });
    const a = await ask(ai, OFFLINE(prompt), { search: false, otherModels: true, label: "price estimate" });
    return { text: a.text, sources: [], estimate: true };
  }
}
const ESTIMATE_NOTE = "Estimate, not checked online";

function failure(e: unknown): string {
  if (e instanceof AllKeysFailed) return e.reasons.at(-1) ?? e.message;
  return e instanceof Error ? e.message : String(e);
}

/* ------------------------------- lookups ------------------------------ */

/** One place or ride (the search button on a row). */
export async function lookupOne(ai: unknown, q: Lookup): Promise<PriceResult> {
  const key = cacheKey(q);
  const hit = (await cached([key])).get(key);
  if (hit) return hit;
  const searchUrl = searchUrlOf(q);
  let a;
  try { a = await askPrice(ai, singlePrompt(q)); }
  catch (e) {
    if (e instanceof AiUnavailable) return { found: false, note: "no-key", searchUrl };
    log("warn", "price lookup failed", { err: failure(e) });
    return { found: false, note: `Price search failed: ${failure(e)}`.slice(0, 200), searchUrl }; // not remembered: try again later
  }
  const p = parseObject(a.text);
  const r: PriceResult = p && p.found && p.amount >= 0 && Number.isFinite(p.amount)
    ? { found: true, amount: Math.round(p.amount * 100) / 100, currency: p.currency, note: (a.estimate ? `${ESTIMATE_NOTE}: ${p.note}` : p.note).slice(0, 160), sources: a.sources.slice(0, 4), ...(a.estimate ? { estimate: true } : {}) }
    : { found: false, note: p?.note || "Couldn't find a reliable adult price.", searchUrl };
  await remember([[key, r]]);
  return r;
}

/**
 * Entry prices for many places at once. Remembered ones come from the cache; the rest are asked
 * BATCH at a time per city, in one request each. Results are in the same order as `places`.
 */
export async function lookupEntries(ai: unknown, places: { place: string; city: string }[], currency: string): Promise<{ results: PriceResult[]; requests: number; cached: number }> {
  const qs: Lookup[] = places.map((p) => ({ kind: "entry", place: p.place.trim(), city: p.city.trim(), currency }));
  const keys = qs.map(cacheKey);
  const hits = await cached([...new Set(keys)]);
  const results: (PriceResult | null)[] = keys.map((k) => hits.get(k) ?? null);

  // misses, once each, grouped by city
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
    const city = qs[idx[0]].city ?? "";
    requests++;
    let rows: BatchRow[] = [];
    let sources: Source[] = [];
    let err = "";
    let estimate = false;
    try {
      const a = await askPrice(ai, batchPrompt(idx.map((i) => qs[i].place!), city, currency));
      rows = parseArray(a.text);
      sources = a.sources;
      estimate = a.estimate;
    } catch (e) {
      if (e instanceof AiUnavailable) { idx.forEach((i) => (results[i] = { found: false, note: "no-key", searchUrl: searchUrlOf(qs[i]) })); continue; }
      err = failure(e);
      log("warn", "price batch failed", { err, places: idx.length });
    }
    idx.forEach((i, pos) => {
      const row = rows.find((r) => Number(r.n) === pos + 1) ?? rows[pos];
      const amount = num(row?.amount);
      if (err) { results[i] = { found: false, note: `Price search failed: ${err}`.slice(0, 200), searchUrl: searchUrlOf(qs[i]) }; return; }
      const found = !!row && row.found !== false && row.found !== "false" && Number.isFinite(amount) && amount >= 0;
      const src = estimate ? [] : typeof row?.source === "string" && /^https?:\/\//.test(row.source) ? [{ title: "", url: row.source }] : sources.slice(0, 1);
      const note = String(row?.note ?? "");
      const r: PriceResult = found
        ? { found: true, amount: Math.round(amount * 100) / 100, currency: String(row!.currency ?? ""), note: (estimate ? `${ESTIMATE_NOTE}${note ? `: ${note}` : ""}` : note).slice(0, 160), sources: src, ...(estimate ? { estimate: true } : {}) }
        : { found: false, note: String(row?.note ?? "") || "Couldn't find a reliable adult price.", searchUrl: searchUrlOf(qs[i]) };
      results[i] = r;
      fresh.push([keys[i], r]);
    });
  }
  await remember(fresh);
  // duplicates of a place get the same answer
  keys.forEach((k, i) => { if (!results[i]) results[i] = results[firstOf.get(k)!]; });
  return { results: results as PriceResult[], requests, cached: keys.filter((k) => hits.has(k)).length };
}
