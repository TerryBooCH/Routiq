"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Loader2, RefreshCw, Search } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { type Day, type Item, type Travel, baseCity, travelMinutes } from "@/lib/itinerary";
import { useTrip } from "./context";
import { dayCities } from "./places";
import type { FareResult } from "./fare";

/** Rows that aren't places you pay to enter: never looked up. */
export const NOT_A_PLACE = /^(breakfast|brunch|lunch|dinner|supper|snacks?|coffee|meal|eat|food|rest|nap|sleep|free time|free|shopping|shop|pack(ing)?|shower|check[- ]?(in|out)|hotel|airport|walk(ing)?|wander|explore|travel|commute|drive|flight|train|bus|taxi)\b.{0,25}$/i;

type Info = { closedDays: number[]; closedRanges: { from: string; to: string }[]; hours: string };
export type PlaceResult = FareResult & { info?: Info; origin?: "web" | "wikivoyage" | "knowledge" };

const failed = (r?: PlaceResult) => !r || (!r.found && /search failed|no-key/i.test(r.note));

/** What a lookup result changes on a row. */
export function patchFor(it: Item, r: PlaceResult, recheck = false): Partial<Item> {
  const p: Partial<Item> = {};
  if (r.found && (it.cost == null || (it.costEstimate && (!r.estimate || recheck)))) {
    p.cost = r.amount; p.costSource = r.sources[0]?.url ?? ""; p.costEstimate = !!r.estimate;
  }
  if (r.info && !failed(r)) { p.closedDays = r.info.closedDays; p.closedRanges = r.info.closedRanges; p.hours = r.info.hours; p.infoChecked = true; }
  return p;
}

const mapItems = (days: Day[], fn: (it: Item) => Item | null) => days.map((d) => ({
  ...d, entries: d.entries.map((e) => (e.kind === "activity" ? { ...e, items: e.items.map((it) => fn(it) ?? it) } : e)),
}));

type Group = { key: string; place: string; city: string; ids: string[] };

/**
 * "Find prices & opening days": every place without a price or opening info, once each, same-city places
 * together (8 per request, 2 requests at a time). "Re-check estimates": the AI-estimated prices again.
 */
export function usePlaceLookup() {
  const { trip, setDays, cur } = useTrip();
  const { days } = trip;
  const tried = useRef(new Set<string>());
  const [state, setState] = useState<{ done: number; of: number; found: number; estimates: number; recheck: boolean; why?: string } | null>(null);

  const groups = (pick: (it: Item) => boolean) => {
    const g = new Map<string, Group>();
    for (const d of days) for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      for (const it of e.items) {
        const place = it.text.trim();
        if (!place || NOT_A_PLACE.test(place) || !pick(it)) continue;
        const city = baseCity(d.city);
        const key = `${place.toLowerCase()}|${city.toLowerCase()}`;
        const x = g.get(key) ?? { key, place, city, ids: [] };
        x.ids.push(it.id); g.set(key, x);
      }
    }
    return [...g.values()];
  };
  const missing = useMemo(() => groups((it) => it.cost == null || !it.infoChecked).filter((g) => !tried.current.has(g.key)), [days, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const estimates = useMemo(() => groups((it) => it.costEstimate), [days]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (recheck = false) => {
    const todo = recheck ? estimates : missing;
    if (!todo.length) return;
    const byCity = new Map<string, Group[]>();
    for (const t of todo) byCity.set(t.city.toLowerCase(), [...(byCity.get(t.city.toLowerCase()) ?? []), t]);
    const batches = [...byCity.values()].flatMap((g) => Array.from({ length: Math.ceil(g.length / 8) }, (_, i) => g.slice(i * 8, i * 8 + 8)));
    let found = 0, done = 0, est = 0, why = "", stop = false;
    setState({ done: 0, of: todo.length, found: 0, estimates: 0, recheck });

    const one = async (batch: Group[]) => {
      if (stop) return;
      try {
        const r = await api<{ results: PlaceResult[] }>("/api/lookup/prices", { method: "POST", body: { places: batch.map((b) => ({ place: b.place, city: b.city })), currency: cur, recheck } });
        const byId = new Map<string, PlaceResult>();
        batch.forEach((b, i) => {
          const x = r.results[i];
          if (!failed(x)) tried.current.add(b.key); // failures can be retried
          if (x?.found) { found++; if (x.estimate) est++; } else if (x?.note && x.note !== "no-key") why = x.note;
          if (x) for (const id of b.ids) byId.set(id, x);
        });
        if (byId.size) setDays((ds) => mapItems(ds, (it) => { const x = byId.get(it.id); if (!x) return null; const p = patchFor(it, x, recheck); return Object.keys(p).length ? { ...it, ...p } : null; }));
      } catch (e) { why = e instanceof Error ? e.message : "Lookup failed"; }
      done += batch.length;
      if (!found && /search failed|limit/i.test(why)) stop = true; // search down / daily limit: don't fail every place
      setState({ done: stop ? todo.length : done, of: todo.length, found, estimates: est, recheck });
    };
    const queue = batches.slice();
    await Promise.all([0, 1].map(async () => { while (queue.length && !stop) await one(queue.shift()!); }));
    setState({ done: todo.length, of: todo.length, found, estimates: est, recheck, why: found < todo.length && why ? why : undefined });
    setTimeout(() => setState(null), est ? 15000 : 8000);
  };

  // Prices saved before estimates were marked: ask the server which ones were AI estimates (no AI call).
  const audited = useRef(false);
  useEffect(() => {
    if (audited.current) return;
    audited.current = true;
    const unmarked: { id: string; place: string; city: string; amount: number }[] = [];
    for (const d of days) for (const e of d.entries) if (e.kind === "activity") for (const it of e.items) {
      if (it.cost != null && !it.costSource && !it.costEstimate && it.text.trim()) unmarked.push({ id: it.id, place: it.text.trim(), city: baseCity(d.city), amount: it.cost });
    }
    if (!unmarked.length) return;
    api<{ estimate: boolean[] }>("/api/lookup/estimates", { method: "POST", body: { items: unmarked.slice(0, 400).map(({ place, city, amount }) => ({ place, city, amount })), currency: cur } })
      .then((r) => {
        const ids = new Set(unmarked.filter((_, i) => r.estimate[i]).map((u) => u.id));
        if (ids.size) setDays((ds) => mapItems(ds, (it) => (ids.has(it.id) && !it.costEstimate ? { ...it, costEstimate: true } : null)));
      })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { missing, estimates, state, run };
}

/** "Fill travel times": AI estimates for legs with from + to but no duration. */
export function useTravelTimes() {
  const { trip, setDays } = useTrip();
  const [state, setState] = useState<{ busy: boolean; msg: string } | null>(null);
  const legs = useMemo(() => trip.days.flatMap((d) => d.entries.flatMap((e) =>
    e.kind === "travel" && e.from.trim() && e.to.trim() && travelMinutes(e) == null && e.mode !== "flight" ? [{ t: e, city: baseCity(d.city), cities: dayCities(d.city), hotel: d.hotel.trim() }] : [])), [trip.days]);
  // "Hotel" on its own means that night's hotel, which can actually be found on a map
  const named = (s: string, hotel: string) => (hotel && /^(the |my |back to (the )?)?hotel$/i.test(s.trim()) ? hotel : s);

  const run = async () => {
    if (!legs.length) return;
    setState({ busy: true, msg: "" });
    try {
      const r = await api<{ results: { minutes: number | null; note: string }[]; error?: string; source?: "distance" }>("/api/lookup/travel-times", {
        method: "POST", body: { legs: legs.slice(0, 60).map(({ t, city, cities, hotel }) => ({ from: named(t.from, hotel), to: named(t.to, hotel), mode: t.mode, city, cities: cities.slice(0, 4) })) },
      });
      const byId = new Map<string, number>();
      legs.slice(0, 60).forEach(({ t }, i) => { const m = r.results[i]?.minutes; if (m != null) byId.set(t.id, m); });
      if (byId.size) setDays((ds) => ds.map((d) => ({ ...d, entries: d.entries.map((e) => (e.kind === "travel" && byId.has(e.id) && travelMinutes(e) == null ? { ...e, minutes: byId.get(e.id)!, minutesEstimate: true } as Travel : e)) })));
      const how = r.source === "distance" ? "rough estimates from the distance, marked ≈" : "estimates, marked ≈";
      const n = Math.min(legs.length, 60);
      setState({ busy: false, msg: r.error ? `Filled ${byId.size} of ${n} (${how}). ${r.error}` : byId.size ? `Filled ${byId.size} of ${n} travel times (${how}).${byId.size < n ? " The rest couldn't be found on the map: type them in." : ""}` : "Couldn't find these places on the map. Type the times in, or check them on Google Maps." });
    } catch (e) {
      setState({ busy: false, msg: e instanceof Error ? e.message : "Couldn't estimate travel times" });
    }
    setTimeout(() => setState(null), 9000);
  };
  return { legs, state, run };
}

const btn = "inline-flex h-9 whitespace-nowrap items-center gap-1.5 rounded-xl bg-surface px-3 text-sm font-bold text-accent ring-1 ring-line hover:ring-accent disabled:opacity-70";

/** The lookup buttons shown above the itinerary. */
export function LookupBar({ times = true }: { times?: boolean }) {
  const { fareLookup } = useTrip();
  const p = usePlaceLookup();
  const t = useTravelTimes();
  const s = p.state;
  const busy = !!s && s.done < s.of;
  // price lookups need an AI key; travel times work for everyone (from the distance without one)
  const showPlaces = fareLookup && (p.missing.length > 0 || !!s);
  const showRecheck = fareLookup && p.estimates.length > 0 && !s;
  const showTimes = times && (t.legs.length > 0 || !!t.state);
  if (!showPlaces && !showRecheck && !showTimes) return null;
  return (
    <div className="no-print flex flex-wrap items-center justify-end gap-2">
      {showPlaces && (
        <button onClick={() => void p.run(false)} disabled={!!s} title="Look up the adult entry price, opening hours and closing days of every place that doesn't have them yet" className={btn}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          {s ? (busy ? `${s.recheck ? "Re-checking" : "Looking up"}… ${s.done} of ${s.of} done` : `Added ${s.found} of ${s.of} prices`) : `Find prices & opening days (${p.missing.length})`}
        </button>
      )}
      {showRecheck && (
        <button onClick={() => void p.run(true)} title="Look the AI-estimated prices up again (useful once web search works on your keys)" className={cn(btn, "font-semibold text-muted")}>
          <RefreshCw className="size-4" />Re-check {p.estimates.length} estimate{p.estimates.length === 1 ? "" : "s"}
        </button>
      )}
      {showTimes && (
        <button onClick={() => void t.run()} disabled={!!t.state?.busy} title="Estimate how long each ride takes, for rides that have no time yet" className={btn}>
          {t.state?.busy ? <Loader2 className="size-4 animate-spin" /> : <Clock className="size-4" />}
          {t.state?.busy ? "Estimating…" : `Fill travel times (${t.legs.length})`}
        </button>
      )}
      {(s && s.done >= s.of && (s.estimates || s.why)) || t.state?.msg ? (
        <span className="w-full text-right text-xs text-muted">
          {s && s.done >= s.of && s.estimates ? `${s.estimates} ${s.estimates === 1 ? "is an AI estimate" : "are AI estimates"} (marked ≈): web search isn't available on your keys and Wikivoyage didn't list ${s.estimates === 1 ? "it" : "them"}. ` : ""}
          {s && s.done >= s.of && s.why ? (s.found ? "Some weren't found. " : `${s.why} `) : ""}
          {t.state?.msg}
        </span>
      ) : null}
    </div>
  );
}
