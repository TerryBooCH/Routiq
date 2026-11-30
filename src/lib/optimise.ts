import { estimateTravel } from "./geo";
import { checkHours } from "./hours";
import { computeSchedule, summarise, validateDay, type DayCtx, type SchedStop, type Scheduled } from "./schedule";

export type Leg = { minutes: number; meters: number; source: string };
/** Optional provider (e.g. Google Route Matrix) keyed `${fromStopId}>${toStopId}`. Falls back to estimate. */
export type LegMatrix = Record<string, Leg>;

export type OptimiseResult = {
  method: "exhaustive" | "nn+2opt" | "noop";
  order: string[];
  changed: boolean;
  before: ReturnType<typeof summarise> & { critical: number; warnings: number };
  after: ReturnType<typeof summarise> & { critical: number; warnings: number };
  changes: { stopId: string; name: string; fromIndex: number; toIndex: number; fromArrive: number; toArrive: number }[];
  suggestedDrops: { stopId: string; name: string; reason: string }[];
  pinned: string[];
  notes: string[];
};

function withLegs(order: SchedStop[], matrix?: LegMatrix): SchedStop[] {
  return order.map((s, i) => {
    if (!i) return { ...s, travelMin: null };
    const prev = order[i - 1];
    const m = matrix?.[`${prev.id}>${s.id}`];
    if (m) return { ...s, travelMin: m.minutes, travelMeters: m.meters, travelSource: m.source };
    if (prev.place && s.place) {
      const e = estimateTravel(prev.place, s.place, s.travelMode);
      return { ...s, travelMin: e.minutes, travelMeters: e.meters, travelSource: e.source };
    }
    return { ...s, travelMin: 0, travelMeters: 0, travelSource: "none" };
  });
}

function cost(order: SchedStop[], ctx: DayCtx, matrix?: LegMatrix): number {
  const buffer = ctx.mode === "BALANCED" ? 15 : 0;
  const sched = computeSchedule(withLegs(order, matrix), ctx.dayStartMin, buffer);
  const sum = summarise(sched);
  let c = sum.travelMin;
  let prio = 0;
  for (const s of sched) {
    if (s.kind === "PLACE" && s.place) {
      const h = checkHours(s.place.hours, ctx.dow, s.arrive, s.depart);
      if (h.known && !h.open) c += h.fullyClosedThatDay ? 240 : 90;
    }
    // earlier slot for higher-priority places (weights 1..5)
    prio += (s.priority || 3) * ((s.arrive - ctx.dayStartMin) / 60) * (ctx.mode === "MAX_COVERAGE" ? 1.2 : 0.5);
  }
  const overrun = Math.max(0, sum.endMin - ctx.dayEndMin);
  c += overrun * 0.8 + prio;
  // pinned stops that now overlap / lack transfer time are heavily penalised
  const issues = validateDay(sched, ctx);
  c += issues.filter((i) => i.severity === "critical").length * 500;
  return c;
}

function* permutations<T>(arr: T[]): Generator<T[]> {
  if (arr.length <= 1) { yield arr.slice(); return; }
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) yield [arr[i], ...p];
  }
}

const metrics = (stops: SchedStop[], ctx: DayCtx, matrix?: LegMatrix) => {
  const sched = computeSchedule(withLegs(stops, matrix), ctx.dayStartMin, ctx.mode === "BALANCED" ? 15 : 0);
  const issues = validateDay(sched, ctx).filter((i) => !i.overridden);
  return { sched, m: { ...summarise(sched), critical: issues.filter((i) => i.severity === "critical").length, warnings: issues.filter((i) => i.severity === "warning").length } };
};

/**
 * Reorders un-pinned stops. Pinned (confirmed) stops never move — the optimiser slots free stops
 * into the gaps between them. Returns a PROPOSAL; nothing is persisted here.
 */
export function optimiseDay(stops: SchedStop[], ctx: DayCtx, matrix?: LegMatrix, opts: { external?: { engine: string; order: string[] }[] } = {}): OptimiseResult {
  const pinnedIdx = stops.map((s, i) => (s.confirmed ? i : -1)).filter((i) => i >= 0);
  const freeStops = stops.filter((s) => !s.confirmed);
  const before = metrics(stops, ctx, matrix);
  const notes: string[] = [];

  if (freeStops.length < 2) {
    return { method: "noop", order: stops.map((s) => s.id), changed: false, before: before.m, after: before.m, changes: [], suggestedDrops: [], pinned: pinnedIdx.map((i) => stops[i].id), notes: ["Nothing to reorder: fewer than two unconfirmed stops."] };
  }

  const rebuild = (free: SchedStop[]) => {
    const it = free[Symbol.iterator]();
    return stops.map((s) => (s.confirmed ? s : it.next().value as SchedStop));
  };

  let best = freeStops;
  let bestCost = cost(rebuild(freeStops), ctx, matrix);
  let method: OptimiseResult["method"];

  if (freeStops.length <= 8) {
    method = "exhaustive";
    for (const p of permutations(freeStops)) {
      const c = cost(rebuild(p), ctx, matrix);
      if (c < bestCost - 1e-9) { bestCost = c; best = p; }
    }
  } else {
    method = "nn+2opt";
    // nearest neighbour seed from first place
    const rem = [...freeStops];
    const seq: SchedStop[] = [rem.shift()!];
    while (rem.length) {
      const last = seq[seq.length - 1];
      let bi = 0, bd = Infinity;
      rem.forEach((s, i) => {
        const d = last.place && s.place ? estimateTravel(last.place, s.place, s.travelMode).minutes : 0;
        if (d < bd) { bd = d; bi = i; }
      });
      seq.push(rem.splice(bi, 1)[0]);
    }
    let cur = seq; let curCost = cost(rebuild(cur), ctx, matrix);
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < cur.length - 1; i++) for (let j = i + 1; j < cur.length; j++) {
        const cand = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)];
        const c = cost(rebuild(cand), ctx, matrix);
        if (c < curCost - 1e-9) { cur = cand; curCost = c; improved = true; }
      }
    }
    if (curCost < bestCost) { best = cur; bestCost = curCost; }
  }

  // Orders proposed by an external solver (e.g. OR-Tools) compete on the SAME cost function; the cheapest wins.
  let engineUsed: string | null = null;
  for (const ext of opts.external ?? []) {
    const byId = new Map(freeStops.map((f) => [f.id, f]));
    const free = ext.order.map((id) => byId.get(id)).filter((x): x is SchedStop => !!x);
    if (free.length !== freeStops.length) continue; // ignore malformed solutions
    const c = cost(rebuild(free), ctx, matrix);
    if (c < bestCost - 1e-9) { bestCost = c; best = free; engineUsed = ext.engine; }
  }
  if (engineUsed) notes.push(`Best plan came from the ${engineUsed} solver.`);
  const newOrder = rebuild(best);
  const after = metrics(newOrder, ctx, matrix);
  const changed = newOrder.some((s, i) => s.id !== stops[i].id);

  const nameOf = (s: SchedStop) => s.place?.name ?? s.title ?? "Stop";
  const changes: OptimiseResult["changes"] = [];
  newOrder.forEach((s, ti) => {
    const fi = stops.findIndex((x) => x.id === s.id);
    if (fi !== ti) {
      const fromArrive = before.sched.find((x) => x.id === s.id)!.arrive;
      const toArrive = after.sched.find((x) => x.id === s.id)!.arrive;
      changes.push({ stopId: s.id, name: nameOf(s), fromIndex: fi, toIndex: ti, fromArrive, toArrive });
    }
  });

  // Maximum-coverage fit check: if the day still overruns, SUGGEST (never apply) dropping the lowest-priority free stops.
  const suggestedDrops: OptimiseResult["suggestedDrops"] = [];
  if (ctx.mode === "MAX_COVERAGE" || ctx.mode === "BALANCED") {
    let cur = newOrder; let guard = 0;
    while (guard++ < 10 && metrics(cur, ctx, matrix).m.endMin > ctx.dayEndMin) {
      const candidates = cur.filter((s) => !s.confirmed && s.kind === "PLACE");
      if (!candidates.length) break;
      const worst = candidates.sort((a, b) => a.priority - b.priority || b.durationMin - a.durationMin)[0];
      suggestedDrops.push({ stopId: worst.id, name: nameOf(worst), reason: `Day would still end after ${Math.floor(ctx.dayEndMin / 60)}:00; lowest-priority unconfirmed stop.` });
      cur = cur.filter((s) => s.id !== worst.id);
    }
  }
  if (!changed) notes.push("Current order is already the best found for travel time, opening hours and priority.");
  if (pinnedIdx.length) notes.push(`${pinnedIdx.length} confirmed stop(s) were left exactly as you set them.`);
  if (before.sched.some((s) => s.legSource === "haversine-estimate")) notes.push("Some travel times are straight-line estimates (Google Routes unavailable or not yet fetched).");

  return { method, order: newOrder.map((s) => s.id), changed, before: before.m, after: after.m, changes, suggestedDrops, pinned: pinnedIdx.map((i) => stops[i].id), notes };
}

export type { Scheduled };
