import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";

/** Latest stored user rate for base→quote (or the inverse). Rates are append-only history; old expenses never change. */
export async function storedRate(userId: string, base: string, quote: string): Promise<{ rate: number; source: string; asOf: Date } | null> {
  if (base === quote) return { rate: 1, source: "identity", asOf: new Date() };
  const direct = await db.exchangeRate.findFirst({ where: { userId, base, quote }, orderBy: { asOf: "desc" } });
  const inv = await db.exchangeRate.findFirst({ where: { userId, base: quote, quote: base }, orderBy: { asOf: "desc" } });
  if (direct && (!inv || direct.asOf >= inv.asOf)) return { rate: direct.rate, source: direct.source, asOf: direct.asOf };
  if (inv) return { rate: 1 / inv.rate, source: inv.source + " (inverse)", asOf: inv.asOf };
  return null;
}

/** Optional live lookup from the free Frankfurter (ECB) API. Failure is non-fatal. */
export async function fetchOnlineRate(base: string, quote: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${quote}`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const j: any = await r.json();
    return typeof j.rates?.[quote] === "number" ? j.rates[quote] : null;
  } catch { return null; }
}

export async function resolveRate(userId: string, base: string, quote: string, given?: number | null) {
  if (base === quote) return { rate: 1, source: "identity", asOf: new Date() };
  if (given && given > 0) {
    await db.exchangeRate.create({ data: { userId, base, quote, rate: given, source: "manual" } });
    return { rate: given, source: "manual", asOf: new Date() };
  }
  const s = await storedRate(userId, base, quote);
  if (s) return s;
  const online = await fetchOnlineRate(base, quote);
  if (online) { await db.exchangeRate.create({ data: { userId, base, quote, rate: online, source: "frankfurter" } }); return { rate: online, source: "frankfurter", asOf: new Date() }; }
  throw new HttpError(422, `No exchange rate known for ${base}→${quote}. Enter the rate you used (fxRate).`, { needsRate: true, base, quote });
}
