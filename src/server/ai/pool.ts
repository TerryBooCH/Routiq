/**
 * Shared API-key rotation for Gemini and Claude (ported from Inno-Day-Byte-1's ai/client/key_pool.py).
 *
 * A "slot" is model|key, because quota is counted per model. The pool remembers, per server process:
 *   out of daily quota               rests until the daily reset (midnight Pacific)
 *   rate limited (per-minute limit)  the wait the provider reports, or 60 seconds
 *   invalid / unauthorised key       30 minutes
 *   model retired / unknown (404)    that model is skipped for 6 hours
 * Server busy (503 / 529 / 5xx / timeout) is not a key problem, so it pauses the model (5s, 10s, ... 60s),
 * and the backup model takes over if one is chosen in Settings.
 *
 * Which key a call uses: the priority key first (if on), otherwise the free key that made the fewest
 * requests today, so every key's daily quota is used evenly. If every key is resting, the call waits
 * for the first one to come back, if that's within WAIT_BUDGET_MS; otherwise it fails with the reasons.
 */
import { log } from "@/lib/log";

export type Kind = "fatal" | "invalid" | "quota" | "rate" | "busy" | "model";
export type Classified = { kind: Kind; waitS?: number | null; reason: string };

const REST_S: Record<Exclude<Kind, "fatal" | "busy">, number> = { invalid: 30 * 60, quota: 60 * 60, rate: 60, model: 6 * 3600 };
const BUSY_MAX_S = 60;
/** how long a call may wait for a resting key; longer rests fail at once (so another model can be tried) */
const WAIT_BUDGET_MS = 15_000;

export const SEP = "|";
export const slot = (model: string, key: string) => `${model}${SEP}${key}`;
export const splitSlot = (s: string) => { const i = s.indexOf(SEP); return { model: s.slice(0, i), key: s.slice(i + 1) }; };
export const mask = (k: string) => (k.length > 8 ? `••••${k.slice(-4)}` : "••••");

/** Seconds until midnight US Pacific, when Gemini's daily quotas reset. */
export function secondsToDailyReset(now = new Date()): number {
  const pt = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const next = new Date(pt); next.setHours(24, 0, 5, 0);
  return Math.max(60, (next.getTime() - pt.getTime()) / 1000);
}

/** "retry in 31s", "retryDelay": "31s", "Please try again in 1m20s" -> seconds */
export function parseWait(text: string): number | null {
  const m = text.match(/(?:retry(?:Delay)?["']?\s*[:=]?\s*["']?|try again in|retry in|after)\s*(?:(\d+)m)?\s*(\d+(?:\.\d+)?)\s*s/i);
  if (!m) return null;
  return (Number(m[1] ?? 0) * 60) + Number(m[2]);
}

export class AllKeysFailed extends Error {
  constructor(message: string, public reasons: string[]) { super(message); }
}

type Rest = { until: number; kind: Kind; reason: string };

class Pool {
  rests = new Map<string, Rest>();
  goneModels = new Map<string, number>();
  busy = new Map<string, { until: number; step: number }>();
  used = new Map<string, { day: string; n: number }>();

  private today() { return new Date().toISOString().slice(0, 10); }
  count(s: string) { const u = this.used.get(s); return u && u.day === this.today() ? u.n : 0; }
  bump(s: string) { this.used.set(s, { day: this.today(), n: this.count(s) + 1 }); }
  resting(s: string, now = Date.now()) { const r = this.rests.get(s); if (r && r.until > now) return r; if (r) this.rests.delete(s); return null; }
  modelGone(m: string) { const t = this.goneModels.get(m); return !!t && t > Date.now(); }
  modelBusy(m: string) { const b = this.busy.get(m); return b && b.until > Date.now() ? b.until : 0; }

  fail(s: string, c: Classified) {
    const { model } = splitSlot(s);
    if (c.kind === "model") { this.goneModels.set(model, Date.now() + REST_S.model * 1000); return; }
    if (c.kind === "busy") {
      const step = Math.min(BUSY_MAX_S, (this.busy.get(model)?.step ?? 2.5) * 2);
      this.busy.set(model, { until: Date.now() + step * 1000, step });
      return;
    }
    if (c.kind === "fatal") return;
    const rest = c.kind === "quota" ? Math.max(c.waitS ?? 0, secondsToDailyReset()) : (c.waitS ?? REST_S[c.kind]);
    this.rests.set(s, { until: Date.now() + rest * 1000, kind: c.kind, reason: c.reason });
  }
  ok(s: string) { this.busy.delete(splitSlot(s).model); this.rests.delete(s); }

  status(slots: string[]) {
    const now = Date.now();
    return slots.map((s) => {
      const { model, key } = splitSlot(s);
      const r = this.resting(s, now);
      return { key: mask(key), model, today: this.count(s), resting: !!r, kind: r?.kind ?? "", reason: r?.reason ?? "", backIn: r ? Math.round((r.until - now) / 1000) : 0 };
    });
  }
}

export const POOLS = { gemini: new Pool(), claude: new Pool() };

/**
 * Run `go` on the first slot that works: priority slots first, then the least-used free key on the
 * chosen model, then (if the model is busy, retired, or out of keys) the backup model's slots.
 */
export async function runOnPool<R>(pool: Pool, opts: {
  label: string;
  slots: string[]; priority?: string[]; backup?: string[]; backupPriority?: string[];
  go: (s: string) => Promise<R>;
  classify: (e: unknown) => Classified;
}): Promise<R> {
  const reasons: string[] = [];
  const deadline = Date.now() + WAIT_BUDGET_MS;
  const tried = new Set<string>();

  const pick = (): string | null => {
    const groups = [opts.priority ?? [], opts.slots, opts.backupPriority ?? [], opts.backup ?? []];
    for (const g of groups) {
      const free = g.filter((s) => {
        const { model } = splitSlot(s);
        return !tried.has(s) && !pool.modelGone(model) && !pool.modelBusy(model) && !pool.resting(s);
      });
      if (free.length) return free.sort((a, b) => pool.count(a) - pool.count(b))[0];
    }
    return null;
  };

  for (;;) {
    const s = pick();
    if (!s) {
      // nothing free: wait for the first resting key / busy model to come back, within the budget
      const all = [...(opts.priority ?? []), ...opts.slots, ...(opts.backupPriority ?? []), ...(opts.backup ?? [])].filter((x) => !pool.modelGone(splitSlot(x).model));
      const backAt = Math.min(...all.map((x) => Math.max(pool.resting(x)?.until ?? 0, pool.modelBusy(splitSlot(x).model))).filter((t) => t > 0), Infinity);
      const triedAll = all.every((x) => tried.has(x));
      if (!all.length || backAt === Infinity && triedAll || backAt > deadline) {
        const why = reasons.length ? reasons : all.length ? all.map((x) => pool.resting(x)?.reason).filter((r): r is string => !!r) : ["no usable model or key"];
        throw new AllKeysFailed(`${opts.label}: no key could answer. ${[...new Set(why)].slice(0, 3).join("; ")}`, why);
      }
      if (backAt !== Infinity) await new Promise((r) => setTimeout(r, Math.max(200, backAt - Date.now())));
      tried.clear();
      continue;
    }
    tried.add(s);
    pool.bump(s);
    const { model, key } = splitSlot(s);
    try {
      const r = await opts.go(s);
      pool.ok(s);
      return r;
    } catch (e) {
      const c = opts.classify(e);
      reasons.push(`${model} key ${mask(key)}: ${c.reason}`);
      log("warn", `${opts.label} failed on a key`, { model, key: mask(key), kind: c.kind, reason: c.reason.slice(0, 300) });
      if (c.kind === "fatal") throw new AllKeysFailed(`${opts.label}: ${c.reason}`, reasons);
      pool.fail(s, c);
    }
  }
}
