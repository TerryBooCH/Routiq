"use client";
import { useEffect, useMemo, useState } from "react";
import { DayCards } from "./day-cards";
import {
  ArrowDown, ArrowUp, BedDouble, GripVertical, ChevronDown, CircleHelp, CopyPlus, Map as MapIcon, MapPin, MoreHorizontal, Navigation, Plus, SortAsc,
  StickyNote, Trash2, TriangleAlert, X, Clock, Hourglass, PlaneTakeoff, Loader2, Search, LayoutList, Table2,
} from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Activity, type Day, type Entry, type Gap, type Item, type Travel, type TravelMode,
  MODE_LABEL, TRAVEL_MODES, analyseDay, baseCity, closedOn, dayDate, fmtDay, isLastDay, fmtDuration, fmtTime, lastPlace, mapsDayRoute, mapsDirections, mapsSearch,
  entryEnd, newActivity, newDay, newItem, newTravel, nextStart, sortByTime, travelArrive, travelMinutes, uid,
} from "@/lib/itinerary";
import { AutoText, AutoWidth, DurationField, IconBtn, MoneyField, TimeField, cell } from "@/components/fields";
import { Menu } from "./trip-editor";
import { ModeIcon } from "@/components/mode-icon";
import { move, useTrip } from "./context";
import { FareButton } from "./fare";
import { LookupBar, patchFor, type PlaceResult } from "./lookups";

import { FlightsSection } from "./flights";
import { DayPlate, RideBar, Station } from "@/components/signs";
import { PlaceDnd, StopPlaces, useSortablePlace } from "./place-dnd";

/* ================================================================== */

export function ItineraryTab() {
  const { trip, setDays, focus, goToDay } = useTrip();
  const { days } = trip;
  const [view, setViewState] = useState<"table" | "days">("table");
  useEffect(() => { try { if (localStorage.getItem("routiq:itineraryView") === "days") setViewState("days"); } catch { /* ignore */ } }, []);
  const setView = (v: "table" | "days") => { setViewState(v); try { localStorage.setItem("routiq:itineraryView", v); } catch { /* ignore */ } };
  const addDay = (after = days.length - 1) => {
    // made outside the state update: React may run updaters twice, and focus must point at the day that's kept
    const prev = days[after];
    const atEnd = after === days.length - 1;
    // a new last day is usually the flight home: no hotel. The day before it keeps sleeping where you were.
    const d = newDay(prev ? baseCity(prev.city) : "", atEnd ? "" : prev?.hotel ?? "");
    focus(`city-${d.id}`);
    setDays((ds) => {
    const a = ds.slice();
    if (atEnd && prev && !prev.hotel.trim() && ds[after - 1]?.hotel.trim()) a[after] = { ...prev, hotel: ds[after - 1].hotel };
    a.splice(after + 1, 0, d); return a;
    });
  };

  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="inline-flex rounded-xl border border-line bg-surface2/60 p-1" role="radiogroup" aria-label="How to show the itinerary">
          {([["table", "Table", Table2], ["days", "Day by day", LayoutList]] as const).map(([v, label, Icon]) => (
            <button key={v} role="radio" aria-checked={view === v} onClick={() => setView(v)}
              className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition", view === v ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}>
              <Icon className="size-4" />{label}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1 basis-56"><LookupBar /></div>
      </div>

      <div className="mb-3"><FlightsSection leg="out" /></div>

      {view === "days" ? <DayCards onEdit={(i) => { setView("table"); setTimeout(() => goToDay(i), 60); }} /> : (
      <div className="print-table overflow-clip rounded-2xl border border-line bg-surface shadow-card">
        <div className="hidden border-b-2 border-ink bg-surface text-[13px] font-semibold text-muted md:grid md:grid-cols-[minmax(210px,26%)_1fr]">
          <div className="border-r border-line px-4 py-2.5">The day &amp; where you sleep</div>
          <div className="px-4 py-2.5">What you're doing</div>
        </div>
        {/* places can be dragged between stops and days */}
        <PlaceDnd>
          {days.map((d, i) => <DayRow key={d.id} day={d} index={i} onInsertAfter={() => addDay(i)} />)}
        </PlaceDnd>
        <button onClick={() => addDay()} className="no-print flex w-full items-center justify-center gap-2 py-3.5 text-sm font-semibold text-accent hover:bg-surface2/60">
          <Plus className="size-4" />Add day
        </button>
      </div>
      )}

      <div className="mt-3"><FlightsSection leg="back" /></div>
    </div>
  );
}

/* ================================================================== */

function DayRow({ day: d, index: i, onInsertAfter }: { day: Day; index: number; onInsertAfter: () => void }) {
  const { trip, setDays, focus, showGaps, defaultMode, withUndo } = useTrip();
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

  const insertEntry = (at: number, kind: "activity" | "travel") => {
    const prev = d.entries[at - 1];
    // start when the previous row ends; if it has no end time, leave the time for you to fill in
    const start = prev ? entryEnd(prev) : "";
    let e: Entry;
    if (kind === "activity") { e = newActivity(start); focus(`title-${e.id}`); }
    else {
      const from = lastPlace(prev) || (at === 0 ? (d.hotel || prevCity) : "");
      e = newTravel(start, from, defaultMode); focus(from ? `to-${e.id}` : `from-${e.id}`);
    }
    setDay((day) => { const entries = day.entries.slice(); entries.splice(Math.min(at, entries.length), 0, e); return { ...day, entries }; });
  };
  const removeDay = () => {
    withUndo(`${fmtDay(date) || `Day ${i + 1}`}${d.city ? ` (${d.city})` : ""}`);
    setDays((ds) => ds.filter((_, j) => j !== i));
  };
  const duplicateDay = () => setDays((ds) => {
    const copy: Day = { ...d, id: uid(), entries: d.entries.map((e) => (e.kind === "activity" ? { ...e, id: uid(), items: e.items.map((x) => ({ ...x, id: uid() })) } : { ...e, id: uid() })) };
    const a = ds.slice(); a.splice(i + 1, 0, copy); return a;
  });

  return (
    <section id={`day-${i + 1}`} className="group/day print-row grid scroll-mt-40 border-b border-line md:grid-cols-[minmax(210px,26%)_1fr]" aria-label={`Day ${i + 1}`}>
      {/* LEFT */}
      <div className="border-line bg-surface2/45 md:border-r">
      {/* stays in view beside a long day, so you always know which day you're looking at */}
      <div className="space-y-1.5 px-5 py-5 md:sticky md:top-14 md:px-4 md:py-4">
        <div className="flex items-start gap-2">
          <DayPlate n={i + 1} date={date} className="flex-1" />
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
          className={cn(cell, "font-display text-2xl font-bold leading-tight")}
        />
        {lastDay && !d.hotel && !wantBed ? (
          <div className="flex items-center gap-1.5 text-sm text-muted">
            <PlaneTakeoff className="size-4 shrink-0" aria-hidden />
            <span>Last day, no hotel needed</span>
            <button onClick={() => setWantBed(true)} className="no-print text-xs font-semibold text-accent hover:underline">add one</button>
          </div>
        ) : (
          <div className={cn("flex items-start gap-1.5", !d.hotel.trim() && "print:hidden")}>
            <BedDouble className="mt-[5px] size-4 shrink-0 text-muted" aria-hidden />
            <AutoText value={d.hotel} onChange={(v) => setDay((x) => ({ ...x, hotel: v }))} placeholder="Where are you sleeping?" label={`Day ${i + 1} hotel`} maxLength={300} className="text-sm"
              autoFocus={wantBed && !d.hotel} onBlur={() => setWantBed(false)} />
          </div>
        )}
        <AutoText value={d.notes} onChange={(v) => setDay((x) => ({ ...x, notes: v }))} placeholder="Notes for the day" label={`Day ${i + 1} notes`} maxLength={2000} className={cn("text-xs italic text-muted", !d.notes && "no-print can-hover:opacity-0 transition focus:opacity-100 group-hover/day:opacity-100")} />
        {(spots > 0 || travel > 0 || route) && (
          <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted">
            {spots > 0 && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{spots} place{spots === 1 ? "" : "s"}</span>}
            {travel > 0 && <span className="inline-flex items-center gap-1"><Clock className="size-3" />{fmtDuration(travel)} on the move</span>}
            {route && <a href={route} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-accent hover:underline"><MapIcon className="size-3" />See the day on a map</a>}
          </div>
        )}
      </div>

      </div>

      {/* RIGHT */}
      <div className="min-w-0 px-3 py-4 sm:px-3 sm:py-3">
        {/* the day drawn as a rail line: stops are stations, rides are the green stretches between them */}
        <ol className={cn("relative max-w-[46rem]", d.entries.length > 1 && "before:absolute before:inset-y-4 before:left-[83px] before:w-[3px] before:rounded-full before:bg-rail sm:before:left-[100px]")}>
          {d.entries.map((e, ei) => (
            <li key={e.id}>
              {ei > 0 && <GapLine gap={showGaps ? gaps[ei] : null} onFix={(t) => setDay((x) => ({ ...x, entries: x.entries.map((y, k) => (k === ei ? { ...y, time: t } : y)) }))}
                onInsertTravel={e.kind === "activity" && d.entries[ei - 1]?.kind === "activity" ? () => insertEntry(ei, "travel") : undefined} />}
              {e.kind === "activity"
                ? <BlockRow e={e} day={d} date={date} suggestedStart={ei > 0 ? nextStart(d.entries[ei - 1]) : ""} first={ei === 0} last={ei === d.entries.length - 1}
                    set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Activity) : y)) }))}
                    remove={() => { withUndo(e.title.trim() ? `“${e.title.trim()}”` : "a stop"); setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) })); }}
                    moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))}
                    insertTravelAfter={() => insertEntry(ei + 1, "travel")} />
                : <TravelRow e={e} day={d} first={ei === 0} last={ei === d.entries.length - 1}
                    set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Travel) : y)) }))}
                    remove={() => { withUndo(e.to.trim() ? `the ride to ${e.to.trim()}` : "a ride"); setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) })); }}
                    moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))} />}
            </li>
          ))}
        </ol>
        <div className={cn("no-print flex flex-wrap items-center gap-1 px-1", d.entries.length > 0 && "mt-2")}>
          {d.entries.length === 0 && <span className="mr-2 text-sm text-muted">Nothing planned yet.</span>}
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
  if (!gap && onInsertTravel) return (
    <div className="group/gap no-print relative h-3">
      <button onClick={onInsertTravel} className="absolute left-[98px] top-1/2 z-10 inline-flex -translate-y-1/2 items-center gap-1 rounded-lg bg-surface px-2 py-0.5 text-xs font-semibold text-muted opacity-0 shadow-sm ring-1 ring-line transition hover:text-ink focus:opacity-100 group-hover/gap:opacity-100 sm:left-[116px]">
        <Plus className="size-3" />add travel here
      </button>
    </div>
  );
  return (
    <div className="group/gap no-print flex min-h-6 items-center gap-2 py-0.5 pl-[98px] sm:pl-[116px]">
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

function BlockRow({ e, day, date, first, last, set, remove, moveBy, insertTravelAfter, suggestedStart }: RowProps<Activity> & { date: Date | null; insertTravelAfter: () => void; suggestedStart: string }) {
  const { fmt, focus, withUndo } = useTrip();
  const [noteOpen, setNoteOpen] = useState(false);
  const near = baseCity(day.city);

  const addItem = (after: number) => {
    const it = newItem(); focus(`item-${it.id}`);
    set((x) => { const items = x.items.slice(); items.splice(after + 1, 0, it); return { ...x, items }; });
  };
  const setItem = (id: string, patch: Partial<Item>) => set((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));
  const removeItem = (idx: number) => {
    const prev = e.items[idx - 1];
    focus(prev ? `item-${prev.id}` : `title-${e.id}`);
    set((x) => ({ ...x, items: x.items.filter((_, k) => k !== idx) }));
  };

  return (
    <div className="group/entry grid grid-cols-[4.25rem_14px_1fr_auto] items-start gap-x-1.5 rounded-xl px-1 py-1 hover:bg-surface2/50 sm:grid-cols-[5rem_16px_1fr_auto] sm:px-2">
      <div className="flex flex-col pt-px font-display text-[15px]">
        <TimeField value={e.time} onChange={(v) => set((x) => ({ ...x, time: v }))} label="Start time" format={fmt} className="font-bold" suggested={e.time ? "" : suggestedStart} />
        {/* an empty "until" only shows while you're on this stop, so it isn't repeated down the whole page */}
        <TimeField value={e.endTime} onChange={(v) => set((x) => ({ ...x, endTime: v }))} label="End time" format={fmt} placeholder="until"
          className={cn("text-[13px] text-muted", !e.endTime && "opacity-0 transition focus:opacity-100 group-hover/entry:opacity-100 group-focus-within/entry:opacity-100")} />
      </div>
      <Station dim={!e.time} className="mt-[5px]" />

      <div className="min-w-0">
        <AutoText
          singleLine focusKey={`title-${e.id}`} value={e.title} onChange={(v) => set((x) => ({ ...x, title: v }))} maxLength={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
              ev.preventDefault();
              if (e.items.length) document.querySelector<HTMLElement>(`[data-focus="item-${e.items[0].id}"]`)?.focus();
              else addItem(-1);
            }
          }}
          // a stop that already lists places doesn't need a heading: keep the hint quiet so it doesn't read as content
          placeholder={e.items.length ? "Add a heading (optional)" : "Where to? (e.g. Nagoya Castle area)"} label="Stop name"
          className={cn("text-[15px] font-bold sm:text-[16px]", e.items.length > 0 && "placeholder:text-[13px] placeholder:font-normal placeholder:italic", !e.title.trim() && "print:hidden")}
        />
        {e.notes || noteOpen ? (
          <AutoText value={e.notes} onChange={(v) => set((x) => ({ ...x, notes: v }))} placeholder="Notes" label="Block notes" maxLength={2000}
            autoFocus={noteOpen && !e.notes} onBlur={() => setNoteOpen(false)} className="text-xs text-muted" />
        ) : null}
        <StopPlaces stopId={e.id} ids={e.items.map((x) => x.id)} className={cn(e.items.length > 0 && "mt-0.5")}>
            {e.items.map((it, idx) => (
              <ItemRow key={it.id} it={it} near={near} date={date}
                onChange={(p) => setItem(it.id, p)}
                onEnter={() => addItem(idx)}
                onRemove={() => { if (it.text.trim()) withUndo(`“${it.text.trim()}”`); removeItem(idx); }}
                onBackspaceEmpty={() => removeItem(idx)}
              />
            ))}
        </StopPlaces>
        <button onClick={() => addItem(e.items.length - 1)} className="no-print ml-[3px] mt-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted opacity-60 transition hover:bg-surface2 hover:text-ink hover:opacity-100 focus:opacity-100 group-hover/entry:opacity-100 can-hover:opacity-0">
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

function ItemRow({ it, near, date, onChange, onEnter, onRemove, onBackspaceEmpty }: {
  it: Item; near: string; date: Date | null; onChange: (p: Partial<Item>) => void; onEnter: () => void; onRemove: () => void; onBackspaceEmpty: () => void;
}) {
  const { cur } = useTrip();
  const [noteOpen, setNoteOpen] = useState(false);
  const closed = it.text.trim() ? closedOn(it, date) : "";
  const dnd = useSortablePlace(it.id);
  const money = (
    <MoneyField value={it.cost} onChange={(v) => onChange({ cost: v, costSource: "", costEstimate: false })} currency={cur} label={it.costEstimate ? "Adult entry price (AI estimate)" : "Adult entry price"}
      className="text-[12px] text-muted sm:text-[13px]" />
  );
  return (
    <li ref={dnd.rowRef} style={dnd.rowStyle} className={cn("group/item relative", dnd.isDragging && "z-10 rounded-md bg-accent/[0.06] opacity-50")}>
      <div className="flex flex-wrap items-start gap-x-0.5 sm:flex-nowrap">
        {/* the dot is the drag handle: drag it (hold it on touch screens) to move the place, also to another stop or day */}
        <button type="button" {...dnd.handleProps} aria-label={`Move ${it.text.trim() || "this place"}`} title="Drag to move"
          className="group/grip relative mt-[3px] grid size-[22px] shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted outline-offset-0 hover:bg-surface2 active:cursor-grabbing print:pointer-events-none">
          <span className={cn("size-1.5 rounded-full can-hover:group-hover/item:hidden print:!block", it.optional ? "border border-muted bg-transparent" : "bg-accent/70")} aria-hidden />
          <GripVertical className="absolute hidden size-3.5 can-hover:group-hover/item:block print:!hidden" aria-hidden />
        </button>
        <AutoText
          singleLine focusKey={`item-${it.id}`} value={it.text} onChange={(v) => onChange({ text: v })} maxLength={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) { ev.preventDefault(); onEnter(); }
            if (ev.key === "Backspace" && !it.text) { ev.preventDefault(); onBackspaceEmpty(); }
          }}
          placeholder="Place to visit" label="Place" title={it.hours ? `Usually open ${it.hours}` : undefined}
          className={cn("min-w-0 flex-1 basis-0 text-[14px] sm:text-[15px]", it.optional && "italic text-muted")}
        />
        {it.optional && <span className="mt-1 shrink-0 text-xs font-semibold italic text-muted">if there's time</span>}
        {it.cost != null && it.costEstimate && <span className="mt-[7px] shrink-0 text-[12px] text-muted sm:text-[13px]" title="AI estimate, not checked online. Type a price to replace it.">≈</span>}
        {it.cost != null && money}
        {/* phones: the tools drop onto their own line under the place being edited, so its name keeps the full width */}
        <div className="no-print hidden w-full items-center justify-end transition group-focus-within/item:flex sm:flex sm:w-auto sm:opacity-0 sm:group-focus-within/item:opacity-100 sm:group-hover/item:opacity-100">
          {it.cost == null && money}
          <IconBtn label={it.optional ? "Mark as a must-do" : "Only if there's time"} onClick={() => onChange({ optional: !it.optional })} active={it.optional}><CircleHelp className="size-3.5" /></IconBtn>
          {it.text.trim()
            ? <a href={mapsSearch(it.text, near)} target="_blank" rel="noreferrer" aria-label="Open in Google Maps" title="Open in Google Maps" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink"><MapPin className="size-3.5" /></a>
            : <span className="size-7" />}
          <FareButton compact query={{ kind: "entry", place: it.text, city: near }} onResult={(x) => onChange(patchFor({ ...it, cost: null }, x as PlaceResult))} label="Find the adult entry price and opening days" />
          <IconBtn label="Add a detail" onClick={() => setNoteOpen(true)} disabled={!!it.note}><StickyNote className="size-3.5" /></IconBtn>
          <IconBtn label="Remove place" onClick={onRemove} danger><X className="size-3.5" /></IconBtn>
        </div>
      </div>
      {closed && (
        <div className="ml-6 flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-bad" data-testid="closed-warning">
          <TriangleAlert className="size-3.5" />{closed} on this day{it.hours && <span className="font-normal text-muted">· usually open {it.hours}</span>}
        </div>
      )}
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
    <div className="group/entry relative grid grid-cols-[4.25rem_14px_1fr_auto] items-start gap-x-1.5 px-1 py-1 text-sm sm:grid-cols-[5rem_16px_1fr_auto] sm:px-2">
      <div className="pt-1 font-display text-[15px]">
        <TimeField value={e.time} onChange={(v) => upd({ time: v })} label="Departure time" format={fmt} placeholder="leave" className="font-bold text-sage" />
      </div>
      {/* the ride itself: a thick stretch of line in the ride colour */}
      <RideBar className="-my-1 max-sm:row-span-2" />

      {/* phones: the ride uses the width under its departure time, so "from → to" fits on one line */}
      <div className="min-w-0 rounded-lg bg-sage/[0.08] py-1.5 pl-2.5 pr-2 ring-1 ring-sage/15 max-sm:col-span-2 max-sm:col-start-3 max-sm:row-start-2 max-sm:mt-0.5">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
          <label className="relative inline-flex items-center text-sage">
            <span className="pointer-events-none absolute left-1.5" aria-hidden><ModeIcon mode={e.mode} /></span>
            <select value={e.mode} onChange={(ev) => upd({ mode: ev.target.value as TravelMode })} aria-label="Travel mode"
              className={cn(cell, "w-auto cursor-pointer appearance-none py-0.5 pl-7 pr-5 font-bold text-sage max-sm:w-12 max-sm:text-transparent")} title={MODE_LABEL[e.mode]}>
              {TRAVEL_MODES.filter((m) => m !== "flight" || e.mode === "flight").map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1 size-3 text-muted" />
          </label>
          <AutoWidth focusKey={`from-${e.id}`} value={e.from} onChange={(v) => upd({ from: v })} placeholder="from" label="From" />
          <span className="text-muted" aria-hidden>→</span>
          <AutoWidth focusKey={`to-${e.id}`} value={e.to} onChange={(v) => upd({ to: v })} placeholder="to" label="To" />
          {/* phones: where you're going on the first line, how long it takes on the second */}
          <span className="basis-full sm:hidden" aria-hidden />
          <span className={cn("inline-flex items-center gap-0.5 text-muted", mins == null && "print:hidden")}>
            <Clock className="size-3.5" aria-hidden />
            {e.minutesEstimate && e.minutes != null && <span className="text-muted" title="AI estimate. Type a time to replace it.">≈</span>}
            <DurationField value={e.minutes} onChange={(v) => upd({ minutes: v, minutesEstimate: false })} suggested={e.minutes == null ? mins : null} />
          </span>
          <span className={cn("inline-flex items-center gap-0.5 text-muted", !e.arrive && !arrive && "print:hidden")}>
            <span className="text-xs font-semibold">arrive</span>
            <TimeField value={e.arrive} onChange={(v) => upd({ arrive: v })} label="Arrival time" format={fmt} suggested={!e.arrive ? arrive : ""} placeholder="--" />
          </span>
          {gm && (
            <a href={gm} target="_blank" rel="noreferrer" title="Check the route and travel time on Google Maps" aria-label="Check the route on Google Maps"
              className="no-print ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-bold text-sage ring-1 ring-line hover:bg-surface hover:ring-sage">
              <Navigation className="size-3.5" />Route
            </a>
          )}
        </div>


        {e.service && <p className="mt-1 text-xs font-semibold text-muted">{e.service}</p>}
        {e.notes && <p className="mt-1 whitespace-pre-line text-xs text-muted">{e.notes}</p>}
      </div>

      <div className="no-print col-start-4 row-start-1 opacity-100 transition sm:opacity-0 sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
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
