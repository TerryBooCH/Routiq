import { estimateTravel, type Mode } from "./geo";
import { checkHours, type Period } from "./hours";
import { fmtHM } from "./time";

export type Severity = "critical" | "warning" | "suggestion";

export type SchedPlace = {
  name: string; lat: number; lng: number; hours?: Period[] | null; estCost?: number | null;
};
export type SchedStop = {
  id: string;
  kind: "PLACE" | "MEAL" | "FREE";
  title?: string | null;
  place?: SchedPlace | null;
  /** minutes from local midnight on the trip day (may exceed 1440). null = not yet scheduled */
  arriveMin: number | null;
  durationMin: number;
  travelMode: Mode;
  /** stored leg from previous stop, if known (e.g. from Google Routes) */
  travelMin?: number | null;
  travelMeters?: number | null;
  travelSource?: string | null;
  confirmed: boolean; // user-pinned arrival time: never moved automatically
  priority: number;
  bookingRequired?: boolean;
  booking?: string | null;
  overrides?: string[];
};
export type Scheduled = SchedStop & {
  arrive: number; depart: number; legMin: number; legMeters: number; legSource: string; waitMin: number;
};
export type Issue = {
  code: string; severity: Severity; stopId?: string; message: string; overridden: boolean;
};
export type DayCtx = {
  dow: number; dayStartMin: number; dayEndMin: number; mode: "MAX_COVERAGE" | "BALANCED";
};

export function legBetween(prev: SchedStop | undefined, cur: SchedStop) {
  if (!prev) return { minutes: 0, meters: 0, source: "none" };
  if (cur.travelMin != null) return { minutes: cur.travelMin, meters: cur.travelMeters ?? 0, source: cur.travelSource ?? "manual" };
  if (prev.place && cur.place) {
    const e = estimateTravel(prev.place, cur.place, cur.travelMode);
    return { minutes: e.minutes, meters: e.meters, source: e.source };
  }
  return { minutes: 0, meters: 0, source: "none" };
}

/** Deterministic timeline: pinned (confirmed) stops keep their time; others flow from the previous departure. */
export function computeSchedule(stops: SchedStop[], dayStartMin: number, buffer = 0): Scheduled[] {
  const out: Scheduled[] = [];
  let prevDepart = dayStartMin;
  stops.forEach((s, i) => {
    const prev = i ? stops[i - 1] : undefined;
    const leg = legBetween(prev, s);
    const natural = i === 0 ? (s.arriveMin ?? dayStartMin) : prevDepart + leg.minutes + buffer;
    const arrive = s.confirmed && s.arriveMin != null ? s.arriveMin : natural;
    const waitMin = Math.max(0, arrive - natural);
    const depart = arrive + s.durationMin;
    out.push({ ...s, arrive, depart, legMin: leg.minutes, legMeters: leg.meters, legSource: leg.source, waitMin });
    prevDepart = depart;
  });
  return out;
}

export function summarise(sched: Scheduled[]) {
  const first = sched[0]?.arrive ?? 0;
  const last = sched.length ? sched[sched.length - 1].depart : 0;
  const travel = sched.reduce((s, x) => s + x.legMin, 0);
  const visit = sched.reduce((s, x) => s + x.durationMin, 0);
  const walkMeters = sched.filter((x) => x.travelMode === "WALK").reduce((s, x) => s + x.legMeters, 0);
  const cost = sched.reduce((s, x) => s + (x.place?.estCost ?? 0), 0);
  return {
    stops: sched.length, startMin: first, endMin: last, spanMin: last - first, travelMin: travel, visitMin: visit,
    walkMeters, estCost: cost, plannedHours: Math.round(((last - first) / 60) * 10) / 10,
  };
}

export function validateDay(sched: Scheduled[], ctx: DayCtx): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, severity: Severity, stop: Scheduled | undefined, message: string) =>
    issues.push({ code, severity, stopId: stop?.id, message, overridden: !!stop?.overrides?.includes(code) });

  const label = (s: Scheduled) => s.place?.name ?? s.title ?? "Stop";

  sched.forEach((s, i) => {
    const prev = i ? sched[i - 1] : undefined;
    if (prev) {
      if (s.arrive < prev.depart) {
        add("OVERLAP", "critical", s, `${label(s)} starts at ${fmtHM(s.arrive)} but ${label(prev)} runs until ${fmtHM(prev.depart)}.`);
      } else if (s.arrive < prev.depart + s.legMin) {
        const short = prev.depart + s.legMin - s.arrive;
        add("INSUFFICIENT_TRANSFER", "critical", s, `Only ${s.arrive - prev.depart} min to get from ${label(prev)} to ${label(s)} (needs ~${s.legMin} min, ${short} min short).`);
      }
      if (s.legMin > 90) add("EXCESSIVE_TRAVEL", "warning", s, `${s.legMin} min travel to ${label(s)} — consider a closer stop or a faster mode.`);
      if (s.legSource === "none" && prev.kind === "PLACE" && s.kind === "PLACE") {
        add("MISSING_TRANSPORT", "warning", s, `No travel time known between ${label(prev)} and ${label(s)}.`);
      } else if (s.legSource === "haversine-estimate" && s.legMin >= 25 && (s.travelMode === "TRANSIT" || s.travelMode === "DRIVE")) {
        add("ESTIMATED_TRANSIT", "suggestion", s, `Travel to ${label(s)} is a straight-line estimate; check real ${s.travelMode.toLowerCase()} connections.`);
      }
    }
    if (s.kind === "PLACE" && s.place) {
      const h = checkHours(s.place.hours, ctx.dow, s.arrive, s.depart);
      if (!h.known) add("HOURS_UNKNOWN", "suggestion", s, `Opening hours for ${label(s)} are not available — verify before going.`);
      else if (!h.open) {
        if (h.fullyClosedThatDay) add("CLOSED", "critical", s, `${label(s)} appears closed all day on this weekday.`);
        else {
          const w = h.windows.map(([a, b]) => `${fmtHM(a)}–${fmtHM(b)}`).join(", ");
          add("OUTSIDE_HOURS", "warning", s, `${label(s)} is scheduled ${fmtHM(s.arrive)}–${fmtHM(s.depart)} but is open ${w}.`);
        }
      }
      if (s.durationMin < 10) add("SHORT_DURATION", "suggestion", s, `${s.durationMin} min at ${label(s)} is very short.`);
      if (s.durationMin > 480) add("LONG_DURATION", "warning", s, `${Math.round(s.durationMin / 60)} h at ${label(s)} is unusually long.`);
    }
    if (s.bookingRequired && !s.booking) add("BOOKING_MISSING", "warning", s, `${label(s)} requires booking but no booking info is recorded.`);
    if (s.waitMin > 90 && i > 0) add("LONG_WAIT", "suggestion", s, `${s.waitMin} min idle before ${label(s)}.`);
  });

  if (sched.length) {
    const sum = summarise(sched);
    const maxHours = ctx.mode === "BALANCED" ? 10 : 14;
    if (sum.endMin > 1440) add("PAST_MIDNIGHT", "critical", sched[sched.length - 1], `Day runs past midnight (ends ${fmtHM(sum.endMin)}).`);
    else if (sum.endMin > ctx.dayEndMin) add("DAY_OVERRUN", "warning", sched[sched.length - 1], `Day ends ${fmtHM(sum.endMin)}, after your usual ${fmtHM(ctx.dayEndMin)} finish.`);
    if (sum.spanMin / 60 > maxHours) add("LONG_DAY", "warning", undefined, `${sum.plannedHours} h day exceeds the ${maxHours} h guideline for ${ctx.mode === "BALANCED" ? "Balanced" : "Maximum Coverage"} mode.`);
    if (sum.spanMin > 0 && sum.travelMin / sum.spanMin > 0.45) add("TRAVEL_HEAVY", "warning", undefined, `${Math.round((sum.travelMin / sum.spanMin) * 100)}% of the day is spent travelling.`);
    if (ctx.mode === "MAX_COVERAGE") {
      for (let i = 1; i < sched.length; i++) {
        const gap = sched[i].arrive - (sched[i - 1].depart + sched[i].legMin);
        if (gap > 120 && !sched[i].confirmed) add("GAP", "suggestion", sched[i], `${Math.round(gap / 60 * 10) / 10} h unused before ${label(sched[i])} — room for another stop.`);
      }
      if (sum.startMin > ctx.dayStartMin + 120) add("LATE_START", "suggestion", sched[0], `First stop starts ${fmtHM(sum.startMin)}; Maximum Coverage prefers an early start.`);
    }
  }
  return issues;
}

export const active = (issues: Issue[]) => issues.filter((i) => !i.overridden);
