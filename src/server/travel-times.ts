/**
 * Typical travel times for legs that have no duration yet, estimated by the AI in one request per
 * 12 legs (no web search needed) and remembered in PriceCache for 30 days. Always shown as estimates.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { MODE_LABEL, type TravelMode } from "@/lib/itinerary";
import { AllKeysFailed, ask } from "@/server/ai";
import { parseArray } from "@/server/prices";

export type Leg = { from: string; to: string; mode: TravelMode; city: string };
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
