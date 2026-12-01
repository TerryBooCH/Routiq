"use client";
import { useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, BedDouble, ChevronDown, CircleHelp, CopyPlus, Map as MapIcon, MapPin, MoreHorizontal, Navigation, Plus, SortAsc,
  StickyNote, Trash2, TriangleAlert, X, Clock, Hourglass, PlaneTakeoff, Loader2, Search,
} from "lucide-react";
import { api, cn } from "@/lib/client/api";
import {
  type Activity, type Day, type Entry, type Gap, type Item, type Travel, type TravelMode,
  MODE_LABEL, TRAVEL_MODES, analyseDay, baseCity, dayDate, fmtDay, isLastDay, fmtDuration, fmtTime, lastPlace, mapsDayRoute, mapsDirections, mapsSearch,
  newActivity, newDay, newItem, newTravel, nextStart, sortByTime, travelArrive, travelMinutes, uid,
} from "@/lib/itinerary";
import { AutoText, AutoWidth, DurationField, IconBtn, MoneyField, TimeField, cell } from "@/components/fields";
import { Menu } from "./trip-editor";
import { ModeIcon } from "@/components/mode-icon";
import { move, useTrip } from "./context";
import { FareButton, type FareResult } from "./fare";

/** Rows that aren't places you pay to enter: never looked up. */
const NOT_A_PLACE = /^(breakfast|brunch|lunch|dinner|supper|snacks?|coffee|meal|eat|food|rest|nap|sleep|free time|free|shopping|shop|pack(ing)?|shower|check[- ]?(in|out)|hotel|airport|walk(ing)?|wander|explore|travel|commute|drive|flight|train|bus|taxi)\b.{0,25}$/i;
import { FlightsSection } from "./flights";

/* ================================================================== */

export function ItineraryTab() {
  const { trip, setDays, focus, goToDay, fareLookup, cur } = useTrip();
  const { days, startDate } = trip;
  const [finding, setFinding] = useState<{ done: number; of: number; found: number; estimates?: number; why?: string } | null>(null);

  // Places without an entry price, once each (the same place on two days is looked up once).
  // Skipped: rows already priced, things that aren't places to enter, and places already tried this visit.
  const tried = useRef(new Set<string>());
  const unpriced = useMemo(() => {
    const groups = new Map<string, { place: string; city: string; ids: string[] }>();
    for (const d of days) for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      for (const it of e.items) {
        const place = it.text.trim();
        if (!place || it.cost != null || NOT_A_PLACE.test(place)) continue;
        const city = baseCity(d.city);
        const k = `${place.toLowerCase()}|${city.toLowerCase()}`;
        if (tried.current.has(k)) continue;
        const g = groups.get(k) ?? { place, city, ids: [] };
        g.ids.push(it.id); groups.set(k, g);
      }
    }
    return [...groups.entries()].map(([key, g]) => ({ key, ...g }));
  }, [days, finding]); // eslint-disable-line react-hooks/exhaustive-deps

  const findPrices = async () => {
    const todo = unpriced.slice();
    if (!todo.length) return;
    // same-city places go together, up to 8 per request; two requests run at once
    const byCity = new Map<string, typeof todo>();
    for (const t of todo) byCity.set(t.city.toLowerCase(), [...(byCity.get(t.city.toLowerCase()) ?? []), t]);
    const batches = [...byCity.values()].flatMap((g) => Array.from({ length: Math.ceil(g.length / 8) }, (_, i) => g.slice(i * 8, i * 8 + 8)));
    let found = 0, done = 0, estimates = 0, why = "", stop = false;
    setFinding({ done: 0, of: todo.length, found: 0 });

    const run = async (batch: typeof todo) => {
      if (stop) return;
      try {
        const r = await api<{ results: FareResult[] }>("/api/lookup/prices", { method: "POST", body: { places: batch.map((b) => ({ place: b.place, city: b.city })), currency: cur } });
        const prices = new Map<string, { cost: number; costSource: string }>();
        batch.forEach((b, i) => {
          const x = r.results[i];
          if (x && !/search failed|no-key/i.test(x.found ? "" : x.note)) tried.current.add(b.key); // failures can be retried
          if (x?.found) { found++; if (x.estimate) estimates++; for (const id of b.ids) prices.set(id, { cost: x.amount, costSource: x.sources[0]?.url ?? "" }); }
          else if (x?.note && x.note !== "no-key") why = x.note;
        });
        if (prices.size) setDays((ds) => ds.map((d) => ({ ...d, entries: d.entries.map((e) => e.kind === "activity" ? { ...e, items: e.items.map((it) => (prices.has(it.id) ? { ...it, ...prices.get(it.id)! } : it)) } : e) })));
      } catch (e) { why = e instanceof Error ? e.message : "Lookup failed"; }
      done += batch.length;
      // the search itself is down or the daily limit is hit: stop instead of failing every place
      if (!found && /search failed|limit/i.test(why)) stop = true;
      setFinding({ done: stop ? todo.length : done, of: todo.length, found });
    };
    const queue = batches.slice();
    await Promise.all([0, 1].map(async () => { while (queue.length && !stop) await run(queue.shift()!); }));
    setFinding({ done: todo.length, of: todo.length, found, estimates, why: found < todo.length && why ? why : undefined });
    setTimeout(() => setFinding(null), estimates ? 15000 : 8000);
  };

  const addDay = (after = days.length - 1) => setDays((ds) => {
    const prev = ds[after];
    const atEnd = after === ds.length - 1;
    // a new last day is usually the flight home: no hotel. The day before it keeps sleeping where you were.
    const d = newDay(prev ? baseCity(prev.city) : "", atEnd ? "" : prev?.hotel ?? "");
    focus(`city-${d.id}`);
    const a = ds.slice();
    if (atEnd && prev && !prev.hotel.trim() && ds[after - 1]?.hotel.trim()) a[after] = { ...prev, hotel: ds[after - 1].hotel };
    a.splice(after + 1, 0, d); return a;
  });

  return (
    <div>
      {/* jump between days */}
      {days.length > 3 && (
        <div className="no-print sticky top-[6.25rem] z-10 -mx-5 mb-3 overflow-x-auto bg-bg/90 px-5 py-2 backdrop-blur sm:-mx-6 sm:px-6 md:top-11">
          <div className="flex gap-1.5">
            {days.map((d, i) => (
              <button key={d.id} onClick={() => goToDay(i)}
                className="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium hover:border-accent hover:text-accent">
                {fmtDay(dayDate(startDate, i), { day: "numeric", month: "short" }) || `Day ${i + 1}`}
                {d.city && <span className="ml-1 font-normal text-muted">{baseCity(d.city)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {fareLookup && (unpriced.length > 0 || finding) && (
        <div className="no-print mb-3 flex justify-end">
          <button onClick={() => void findPrices()} disabled={!!finding} title="Search online for the adult entry price of every place that has no price yet"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-surface px-3 text-sm font-bold text-accent ring-1 ring-line hover:ring-accent disabled:opacity-70">
            {finding && finding.done < finding.of ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            {finding ? (finding.done < finding.of ? `Finding prices… ${finding.done} of ${finding.of} done` : `Added ${finding.found} of ${finding.of} prices`) : `Find entry prices (${unpriced.length} place${unpriced.length === 1 ? "" : "s"})`}
          </button>
          {finding && finding.done >= finding.of && (finding.estimates || finding.why) && (
            <span className="ml-2 max-w-md self-center text-xs text-muted">
              {finding.estimates ? `${finding.estimates} ${finding.estimates === 1 ? "is an AI estimate" : "are AI estimates"} (web search isn't available on your keys right now; check them in Settings > AI). ` : ""}
              {finding.why && (finding.found ? "Some weren't found." : finding.why)}
            </span>
          )}
        </div>
      )}

      <div className="mb-3"><FlightsSection leg="out" /></div>

      <div className="print-table overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="hidden border-b border-line bg-surface2/70 text-sm font-bold text-muted md:grid md:grid-cols-[minmax(210px,26%)_1fr]">
          <div className="border-r border-line px-4 py-3">The day &amp; where you sleep</div>
          <div className="px-4 py-3">What you're doing</div>
        </div>
        {days.map((d, i) => <DayRow key={d.id} day={d} index={i} onInsertAfter={() => addDay(i)} />)}
        <button onClick={() => addDay()} className="no-print flex w-full items-center justify-center gap-2 py-3.5 text-sm font-medium text-accent hover:bg-surface2/60">
          <Plus className="size-4" />Add day
        </button>
      </div>

      <div className="mt-3"><FlightsSection leg="back" /></div>
    </div>
  );
}

/* ================================================================== */

function DayRow({ day: d, index: i, onInsertAfter }: { day: Day; index: number; onInsertAfter: () => void }) {
  const { trip, setDays, focus, showGaps, defaultMode } = useTrip();
  const count = trip.days.length;
  const date = dayDate(trip.startDate, i);
  const setDay = (fn: (d: Day) => Day) => setDays((ds) => ds.map((x, j) => (j === i ? fn(x) : x)));
  const gaps = useMemo(() => analyseDay(d.entries), [d.entries]);
  const sorted = useMemo(() => sortByTime(d.entries).every((e, k) => e === d.entries[k]), [d.entries]);
  const spots = d.entries.reduce((n, e) => n + (e.kind === "activity" ? e.items.filter((x) => x.text.trim()).length : 0), 0);
  const travel = d.entries.reduce((n, e) => n + (e.kind === "travel" ? travelMinutes(e) ?? 0 : 0), 0);
  const route = mapsDayRoute(d);
  const prevCity = i > 0 ? baseCity(trip.days[i - 1].city) : "";
  const lastDay = isLastDay(trip.days, i);
  const [wantBed, setWantBed] = useState(false);

  const insertEntry = (at: number, kind: "activity" | "travel") => setDay((day) => {
    const prev = day.entries[at - 1];
    let e: Entry;
    if (kind === "activity") { e = newActivity(nextStart(prev)); focus(`title-${e.id}`); }
    else {
      const from = lastPlace(prev) || (at === 0 ? (day.hotel || prevCity) : "");
      e = newTravel(nextStart(prev), from, defaultMode); focus(from ? `to-${e.id}` : `from-${e.id}`);
    }
    const entries = day.entries.slice(); entries.splice(at, 0, e);
    return { ...day, entries };
  });
  const removeDay = () => {
    if ((d.entries.length || d.hotel || d.notes) && !confirm(`Delete ${fmtDay(date) || `Day ${i + 1}`}${d.city ? ` (${d.city})` : ""} and everything planned on it?`)) return;
    setDays((ds) => ds.filter((_, j) => j !== i));
  };
  const duplicateDay = () => setDays((ds) => {
    const copy: Day = { ...d, id: uid(), entries: d.entries.map((e) => (e.kind === "activity" ? { ...e, id: uid(), items: e.items.map((x) => ({ ...x, id: uid() })) } : { ...e, id: uid() })) };
    const a = ds.slice(); a.splice(i + 1, 0, copy); return a;
  });

  return (
    <section id={`day-${i + 1}`} className="print-row grid scroll-mt-40 border-b border-line md:grid-cols-[minmax(210px,26%)_1fr]" aria-label={`Day ${i + 1}`}>
      {/* LEFT */}
      <div className="space-y-1.5 border-line bg-surface2/35 px-5 py-5 md:border-r md:px-4 md:py-4">
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="text-sm font-bold text-accent">Day {i + 1}</div>
            <div className="font-display text-xl leading-tight">{fmtDay(date, { weekday: "short", day: "numeric", month: "short" }) || <span className="font-sans text-sm font-normal text-muted">Add a first day to see dates</span>}</div>
          </div>
          <div className="no-print">
            <Menu label={`Day ${i + 1} options`} align="right" trigger={<span className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
              { label: "Move day up", icon: ArrowUp, onClick: () => setDays((ds) => move(ds, i, i - 1)), disabled: i === 0 },
              { label: "Move day down", icon: ArrowDown, onClick: () => setDays((ds) => move(ds, i, i + 1)), disabled: i === count - 1 },
              { label: "Insert day after", icon: Plus, onClick: onInsertAfter },
              { label: "Duplicate day", icon: CopyPlus, onClick: duplicateDay },
              { label: "Sort plan by time", icon: SortAsc, onClick: () => setDay((x) => ({ ...x, entries: sortByTime(x.entries) })) },
              { label: "Delete day", icon: Trash2, onClick: removeDay, danger: true, disabled: count <= 1 },
            ]} />
          </div>
        </div>
        <input
          data-focus={`city-${d.id}`} value={d.city} onChange={(e) => setDay((x) => ({ ...x, city: e.target.value }))}
          placeholder={prevCity ? `${prevCity} → …` : "City"} aria-label={`Day ${i + 1} city`} maxLength={200}
          className={cn(cell, "text-lg font-semibold")}
        />
        {lastDay && !d.hotel && !wantBed ? (
          <div className="flex items-center gap-1.5 text-sm text-muted">
            <PlaneTakeoff className="size-4 shrink-0" aria-hidden />
            <span>Last day, no hotel needed</span>
            <button onClick={() => setWantBed(true)} className="no-print text-xs font-semibold text-accent hover:underline">add one</button>
          </div>
        ) : (
          <div className="flex items-start gap-1.5">
            <BedDouble className="mt-[5px] size-4 shrink-0 text-muted" aria-hidden />
            <AutoText value={d.hotel} onChange={(v) => setDay((x) => ({ ...x, hotel: v }))} placeholder="Where are you sleeping?" label={`Day ${i + 1} hotel`} maxLength={300} className="text-sm"
              autoFocus={wantBed && !d.hotel} onBlur={() => setWantBed(false)} />
          </div>
        )}
        <AutoText value={d.notes} onChange={(v) => setDay((x) => ({ ...x, notes: v }))} placeholder="Notes for the day" label={`Day ${i + 1} notes`} maxLength={2000} className={cn("text-xs italic text-muted", !d.notes && "no-print")} />
        {(spots > 0 || travel > 0 || route) && (
          <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted">
            {spots > 0 && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{spots} place{spots === 1 ? "" : "s"}</span>}
            {travel > 0 && <span className="inline-flex items-center gap-1"><Clock className="size-3" />{fmtDuration(travel)} on the move</span>}
            {route && <a href={route} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-accent hover:underline"><MapIcon className="size-3" />See the day on a map</a>}
          </div>
        )}
      </div>

      {/* RIGHT */}
      <div className="min-w-0 px-3 py-4 sm:px-3 sm:py-3">
        {d.entries.length === 0 && <p className="no-print px-2 py-1.5 text-sm text-muted">Nothing planned yet. Add a stop to get started.</p>}
        <ol>
          {d.entries.map((e, ei) => (
            <li key={e.id}>
              {ei > 0 && <GapLine gap={showGaps ? gaps[ei] : null} onFix={(t) => setDay((x) => ({ ...x, entries: x.entries.map((y, k) => (k === ei ? { ...y, time: t } : y)) }))}
                onInsertTravel={e.kind === "activity" && d.entries[ei - 1]?.kind === "activity" ? () => insertEntry(ei, "travel") : undefined} />}
              {e.kind === "activity"
                ? <BlockRow e={e} day={d} suggestedStart={ei > 0 ? nextStart(d.entries[ei - 1]) : ""} first={ei === 0} last={ei === d.entries.length - 1}
                    set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Activity) : y)) }))}
                    remove={() => setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) }))}
                    moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))}
                    insertTravelAfter={() => insertEntry(ei + 1, "travel")} />
                : <TravelRow e={e} day={d} first={ei === 0} last={ei === d.entries.length - 1}
                    set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Travel) : y)) }))}
                    remove={() => setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) }))}
                    moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))} />}
            </li>
          ))}
        </ol>
        <div className="no-print mt-2 flex flex-wrap gap-1 px-1">
          <button onClick={() => insertEntry(d.entries.length, "activity")} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-accent/40 px-3 text-sm font-bold text-accent hover:bg-accent/10"><Plus className="size-4" />Add a stop</button>
          <button onClick={() => insertEntry(d.entries.length, "travel")} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sage/40 px-3 text-sm font-bold text-sage hover:bg-sage/10"><Plus className="size-4" />Add travel</button>
          {!sorted && <button onClick={() => setDay((x) => ({ ...x, entries: sortByTime(x.entries) }))} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-warn hover:bg-warn/10"><SortAsc className="size-4" />Put in time order</button>}
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */

function GapLine({ gap, onFix, onInsertTravel }: { gap: Gap | null; onFix: (t: string) => void; onInsertTravel?: () => void }) {
  const { fmt } = useTrip();
  if (!gap && !onInsertTravel) return <div className="h-1.5" />;
  return (
    <div className="group/gap no-print flex min-h-6 items-center gap-2 py-0.5 pl-[4.5rem] sm:pl-[5.25rem]">
      {gap?.kind === "clash" && (
        <span className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-bad/10 px-2 py-1 text-xs font-semibold text-bad">
          <TriangleAlert className="size-3.5" />This starts {fmtDuration(gap.minutes)} before you get here ({fmtTime(gap.at, fmt)})
          <button onClick={() => onFix(gap.at)} className="rounded-md bg-bad px-1.5 py-0.5 text-white hover:brightness-110 dark:text-bg">Move to {fmtTime(gap.at, fmt)}</button>
        </span>
      )}
      {gap?.kind === "tight" && <span className="inline-flex items-center gap-1 rounded-lg bg-warn/12 px-2 py-1 text-xs font-semibold text-warn"><Hourglass className="size-3.5" />Only {gap.minutes} min to make the change</span>}
      {gap?.kind === "free" && <span className="inline-flex items-center gap-1 text-xs text-muted"><Clock className="size-3.5" />{fmtDuration(gap.minutes)} free</span>}
      {onInsertTravel && (
        <button onClick={onInsertTravel} className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold text-muted opacity-0 transition hover:bg-surface2 hover:text-ink focus:opacity-100 group-hover/gap:opacity-100">
          <Plus className="size-3" />add travel here
        </button>
      )}
    </div>
  );
}

/* ================================================================== */

type RowProps<T> = { e: T; day: Day; first: boolean; last: boolean; set: (fn: (x: T) => T) => void; remove: () => void; moveBy: (dir: -1 | 1) => void };

function BlockRow({ e, day, first, last, set, remove, moveBy, insertTravelAfter, suggestedStart }: RowProps<Activity> & { insertTravelAfter: () => void; suggestedStart: string }) {
  const { fmt, focus } = useTrip();
  const [noteOpen, setNoteOpen] = useState(false);
  const near = baseCity(day.city);

  const addItem = (after: number) => set((x) => {
    const it = newItem(); focus(`item-${it.id}`);
    const items = x.items.slice(); items.splice(after + 1, 0, it); return { ...x, items };
  });
  const setItem = (id: string, patch: Partial<Item>) => set((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));
  const removeItem = (idx: number) => set((x) => {
    const prev = x.items[idx - 1];
    focus(prev ? `item-${prev.id}` : `title-${x.id}`);
    return { ...x, items: x.items.filter((_, k) => k !== idx) };
  });

  return (
    <div className="group/entry grid grid-cols-[4.25rem_1fr_auto] items-start gap-x-1.5 rounded-xl px-1 py-1 hover:bg-surface2/40 sm:grid-cols-[5rem_1fr_auto] sm:px-2">
      <div className="flex flex-col pt-px text-sm">
        <TimeField value={e.time} onChange={(v) => set((x) => ({ ...x, time: v }))} label="Start time" format={fmt} className="font-semibold" suggested={e.time ? "" : suggestedStart} />
        <TimeField value={e.endTime} onChange={(v) => set((x) => ({ ...x, endTime: v }))} label="End time" format={fmt} placeholder="until" className="text-xs text-muted" />
      </div>

      <div className="min-w-0">
        <input
          data-focus={`title-${e.id}`} value={e.title} onChange={(ev) => set((x) => ({ ...x, title: ev.target.value }))} maxLength={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
              ev.preventDefault();
              if (e.items.length) document.querySelector<HTMLElement>(`[data-focus="item-${e.items[0].id}"]`)?.focus();
              else addItem(-1);
            }
          }}
          placeholder="Where to? (e.g. Nagoya Castle area)" aria-label="Stop name" className={cn(cell, "text-[15px] sm:text-[16px] font-bold")}
        />
        {e.notes || noteOpen ? (
          <AutoText value={e.notes} onChange={(v) => set((x) => ({ ...x, notes: v }))} placeholder="Notes" label="Block notes" maxLength={2000}
            autoFocus={noteOpen && !e.notes} onBlur={() => setNoteOpen(false)} className="text-xs text-muted" />
        ) : null}
        {e.items.length > 0 && (
          <ul className="mt-0.5">
            {e.items.map((it, idx) => (
              <ItemRow key={it.id} it={it} near={near}
                onChange={(p) => setItem(it.id, p)}
                onEnter={() => addItem(idx)}
                onRemove={() => removeItem(idx)}
                onBackspaceEmpty={() => removeItem(idx)}
              />
            ))}
          </ul>
        )}
        <button onClick={() => addItem(e.items.length - 1)} className="no-print ml-[3px] mt-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted opacity-60 hover:bg-surface2 hover:text-ink hover:opacity-100 group-hover/entry:opacity-100">
          <Plus className="size-3" />add a place
        </button>
      </div>

      <div className="no-print opacity-100 transition sm:opacity-0 sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
        <Menu label="Block options" trigger={<span className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
          { label: "Add a note", icon: StickyNote, onClick: () => setNoteOpen(true), disabled: !!e.notes },
          { label: "Add travel after this", icon: Navigation, onClick: insertTravelAfter },
          { label: "Move up", icon: ArrowUp, onClick: () => moveBy(-1), disabled: first },
          { label: "Move down", icon: ArrowDown, onClick: () => moveBy(1), disabled: last },
          { label: "Remove this stop", icon: Trash2, onClick: remove, danger: true },
        ]} />
      </div>
    </div>
  );
}

function ItemRow({ it, near, onChange, onEnter, onRemove, onBackspaceEmpty }: {
  it: Item; near: string; onChange: (p: Partial<Item>) => void; onEnter: () => void; onRemove: () => void; onBackspaceEmpty: () => void;
}) {
  const { cur } = useTrip();
  const [noteOpen, setNoteOpen] = useState(false);
  return (
    <li className="group/item">
      <div className="flex items-start gap-1">
        <span className={cn("mt-[11px] size-1.5 shrink-0 rounded-full", it.optional ? "border border-muted bg-transparent" : "bg-accent/70")} aria-hidden />
        <input
          data-focus={`item-${it.id}`} value={it.text} onChange={(ev) => onChange({ text: ev.target.value })} maxLength={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) { ev.preventDefault(); onEnter(); }
            if (ev.key === "Backspace" && !it.text) { ev.preventDefault(); onBackspaceEmpty(); }
          }}
          placeholder="Place to visit" aria-label="Place" className={cn(cell, "min-w-0 flex-1 text-[14px] sm:text-[15px]", it.optional && "italic text-muted")}
        />
        {it.optional && <span className="mt-1 shrink-0 text-xs font-semibold italic text-muted">if there's time</span>}
        <MoneyField value={it.cost} onChange={(v) => onChange({ cost: v, costSource: "" })} currency={cur} label="Adult entry price"
          className={cn("text-[12px] sm:text-[13px] text-muted", it.cost == null && "no-print hidden group-focus-within/item:block sm:block sm:opacity-0 sm:focus:opacity-100 sm:group-hover/item:opacity-100 sm:group-focus-within/item:opacity-100")} />
        {/* phones: actions appear only on the row being edited, so spot names get the full width */}
        <div className="no-print hidden transition group-focus-within/item:flex sm:flex sm:opacity-0 sm:group-focus-within/item:opacity-100 sm:group-hover/item:opacity-100">
          <IconBtn label={it.optional ? "Mark as a must-do" : "Only if there's time"} onClick={() => onChange({ optional: !it.optional })} active={it.optional}><CircleHelp className="size-3.5" /></IconBtn>
          {it.text.trim()
            ? <a href={mapsSearch(it.text, near)} target="_blank" rel="noreferrer" aria-label="Open in Google Maps" title="Open in Google Maps" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink"><MapPin className="size-3.5" /></a>
            : <span className="size-7" />}
          <FareButton compact query={{ kind: "entry", place: it.text, city: near }} onFound={(amount, source) => onChange({ cost: amount, costSource: source })} label="Find the adult entry price" />
          <IconBtn label="Add a detail" onClick={() => setNoteOpen(true)} disabled={!!it.note}><StickyNote className="size-3.5" /></IconBtn>
          <IconBtn label="Remove place" onClick={onRemove} danger><X className="size-3.5" /></IconBtn>
        </div>
      </div>
      {(it.note || noteOpen) && (
        <div className="ml-6 flex items-start gap-1.5">
          <span className="mt-[9px] h-px w-2 shrink-0 bg-muted/60" aria-hidden />
          <AutoText value={it.note} onChange={(v) => onChange({ note: v })} placeholder="A detail (opening hours, what to see…)" label="Place detail" maxLength={1000}
            autoFocus={noteOpen && !it.note} onBlur={() => setNoteOpen(false)} className="text-xs text-muted" />
        </div>
      )}
    </li>
  );
}

/* ================================================================== */

function TravelRow({ e, day, first, last, set, remove, moveBy }: RowProps<Travel>) {
  const { fmt } = useTrip();
  const arrive = travelArrive(e);
  const mins = travelMinutes(e);
  const gm = mapsDirections(withNear(e.from, day), withNear(e.to, day), e.mode);
  const upd = (p: Partial<Travel>) => set((x) => ({ ...x, ...p }));

  return (
    <div className="group/entry relative grid grid-cols-[4.25rem_1fr_auto] items-start gap-x-1.5 px-1 py-1 text-sm sm:grid-cols-[5rem_1fr_auto] sm:px-2">
      <div className="pt-px">
        <TimeField value={e.time} onChange={(v) => upd({ time: v })} label="Departure time" format={fmt} placeholder="leave" className="font-semibold text-sage" />
      </div>

      <div className="min-w-0 rounded-r-xl border-l-[3px] border-dotted border-sage/70 bg-sage/[0.07] py-1.5 pl-3 pr-2">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
          <label className="relative inline-flex items-center text-sage">
            <span className="pointer-events-none absolute left-1.5" aria-hidden><ModeIcon mode={e.mode} /></span>
            <select value={e.mode} onChange={(ev) => upd({ mode: ev.target.value as TravelMode })} aria-label="Travel mode"
              className={cn(cell, "w-auto cursor-pointer appearance-none py-0.5 pl-7 pr-5 font-bold text-sage")}>
              {TRAVEL_MODES.filter((m) => m !== "flight" || e.mode === "flight").map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1 size-3 text-muted" />
          </label>
          <AutoWidth focusKey={`from-${e.id}`} value={e.from} onChange={(v) => upd({ from: v })} placeholder="from" label="From" />
          <span className="text-muted" aria-hidden>→</span>
          <AutoWidth focusKey={`to-${e.id}`} value={e.to} onChange={(v) => upd({ to: v })} placeholder="to" label="To" />
          <span className="inline-flex items-center gap-0.5 text-muted">
            <Clock className="size-3.5" aria-hidden />
            <DurationField value={e.minutes} onChange={(v) => upd({ minutes: v })} suggested={e.minutes == null ? mins : null} />
          </span>
          <span className="inline-flex items-center gap-0.5 text-muted">
            <span className="text-xs font-semibold">arrive</span>
            <TimeField value={e.arrive} onChange={(v) => upd({ arrive: v })} label="Arrival time" format={fmt} suggested={!e.arrive ? arrive : ""} placeholder="--" />
          </span>
        </div>

        <div className="no-print mt-1 flex flex-wrap items-center gap-1.5">
          {gm && (
            <a href={gm} target="_blank" rel="noreferrer" title="Check the route and travel time on Google Maps"
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-surface px-2 text-xs font-bold text-sage ring-1 ring-line hover:ring-sage">
              <Navigation className="size-3.5" />Check on Google Maps
            </a>
          )}
        </div>

        {e.service && <p className="mt-1 text-xs font-semibold text-muted">{e.service}</p>}
        {e.notes && <p className="mt-1 whitespace-pre-line text-xs text-muted">{e.notes}</p>}
      </div>

      <div className="no-print opacity-100 transition sm:opacity-0 sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
        <Menu label="Travel options" trigger={<span className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
          { label: "Swap from / to", icon: SortAsc, onClick: () => upd({ from: e.to, to: e.from }) },
          { label: "Move up", icon: ArrowUp, onClick: () => moveBy(-1), disabled: first },
          { label: "Move down", icon: ArrowDown, onClick: () => moveBy(1), disabled: last },
          { label: "Remove this ride", icon: Trash2, onClick: remove, danger: true },
        ]} />
      </div>
    </div>
  );
}

/** Help Google Maps with short names ("Hotel", "Ropeway") by adding the day's city. */
function withNear(place: string, day: Day) {
  const near = baseCity(day.city);
  const p = place.trim();
  if (!p || !near || p.toLowerCase().includes(near.toLowerCase()) || p.split(/\s+/).length > 3) return p;
  return `${p}, ${near}`;
}
