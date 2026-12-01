"use client";
import { useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, BedDouble, Check, ChevronDown, CircleHelp, CopyPlus, ExternalLink, Map as MapIcon, MoreHorizontal, Navigation, Pencil, Plus, SortAsc,
  StickyNote, Trash2, TriangleAlert, X, Clock, Hourglass, MapPin,
} from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Activity, type Day, type Entry, type Gap, type Item, type Travel, type TravelMode,
  MODE_LABEL, TRAVEL_MODES, analyseDay, baseCity, dayDate, fmtDay, fmtDuration, fmtMoney, fmtTime, lastPlace, mapsDayRoute, mapsDirections, mapsSearch,
  newActivity, newDay, newItem, newTravel, nextStart, sortByTime, travelArrive, travelMinutes, uid,
} from "@/lib/itinerary";
import { AutoText, AutoWidth, DurationField, IconBtn, MoneyField, TimeField, cell } from "@/components/fields";
import { Menu } from "./trip-editor";
import { ModeIcon } from "@/components/mode-icon";
import { move, useTrip } from "./context";

/** One colour per day (like colour-coded pins on a map). All pass 4.5:1 with white numbers. */
export const DAY_COLORS = ["#1971c2", "#c2255c", "#0b7285", "#7048e8", "#b45309", "#1a7f4b", "#c2362b"];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];

/* ================================================================== */

export function ItineraryTab() {
  const { trip, setDays, focus, goToDay } = useTrip();
  const { days, startDate } = trip;

  const addDay = (after = days.length - 1) => setDays((ds) => {
    const prev = ds[after];
    const d = newDay(prev ? baseCity(prev.city) : "", prev?.hotel ?? "");
    focus(`city-${d.id}`);
    const a = ds.slice(); a.splice(after + 1, 0, d); return a;
  });

  return (
    <div>
      {days.length > 3 && (
        <nav aria-label="Jump to a day" className="no-print sticky top-[6.5rem] z-10 -mx-3 mb-3 overflow-x-auto bg-bg/95 px-3 py-2 backdrop-blur sm:-mx-6 sm:px-6 md:top-12">
          <div className="flex gap-1.5">
            {days.map((d, i) => (
              <button key={d.id} onClick={() => goToDay(i)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold hover:border-ink/30">
                <span className="size-2 rounded-full" style={{ background: dayColor(i) }} aria-hidden />
                {fmtDay(dayDate(startDate, i), { day: "numeric", month: "short" }) || `Day ${i + 1}`}
                {d.city && <span className="font-normal text-muted">{baseCity(d.city)}</span>}
              </button>
            ))}
          </div>
        </nav>
      )}

      <div className="print-table rounded-2xl border border-line bg-surface shadow-card">
        <div className="hidden rounded-t-2xl border-b border-line bg-surface2 text-xs font-semibold text-muted md:grid md:grid-cols-[minmax(220px,26%)_1fr]">
          <div className="px-5 py-2.5">Day and where you sleep</div>
          <div className="border-l border-line px-5 py-2.5">Plan</div>
        </div>
        {days.map((d, i) => <DayRow key={d.id} day={d} index={i} onInsertAfter={() => addDay(i)} />)}
        <button onClick={() => addDay()} className="no-print flex w-full items-center justify-center gap-2 rounded-b-2xl py-3.5 text-sm font-semibold text-accent hover:bg-surface2">
          <Plus className="size-4" />Add a day
        </button>
      </div>
    </div>
  );
}

/* ================================================================== */

function DayRow({ day: d, index: i, onInsertAfter }: { day: Day; index: number; onInsertAfter: () => void }) {
  const { trip, setDays, focus, showGaps, defaultMode } = useTrip();
  const count = trip.days.length;
  const date = dayDate(trip.startDate, i);
  const color = dayColor(i);
  const setDay = (fn: (d: Day) => Day) => setDays((ds) => ds.map((x, j) => (j === i ? fn(x) : x)));
  const gaps = useMemo(() => analyseDay(d.entries), [d.entries]);
  const sorted = useMemo(() => sortByTime(d.entries).every((e, k) => e === d.entries[k]), [d.entries]);
  const spots = d.entries.reduce((n, e) => n + (e.kind === "activity" ? e.items.filter((x) => x.text.trim()).length : 0), 0);
  const travel = d.entries.reduce((n, e) => n + (e.kind === "travel" ? travelMinutes(e) ?? 0 : 0), 0);
  const route = mapsDayRoute(d);
  const prevCity = i > 0 ? baseCity(trip.days[i - 1].city) : "";
  let stopNo = 0;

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
    <section id={`day-${i + 1}`} className="print-row grid scroll-mt-40 border-b border-line md:grid-cols-[minmax(220px,26%)_1fr]" aria-label={`Day ${i + 1}`}>
      {/* LEFT: stays in view while you scroll a long day */}
      <div className="px-5 pb-3 pt-5 md:sticky md:top-28 md:self-start md:pb-5">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl text-white" style={{ background: color }}>
            <div className="text-center leading-none">
              <div className="text-[10px] font-semibold uppercase opacity-90">{date ? date.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) : "Day"}</div>
              <div className="text-lg font-bold">{date ? date.getUTCDate() : i + 1}</div>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-muted">Day {i + 1}{date ? ` · ${date.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}` : ""}</div>
            <AutoText focusKey={`city-${d.id}`} value={d.city} onChange={(v) => setDay((x) => ({ ...x, city: v.replace(/\n/g, " ") }))}
              placeholder={prevCity ? `${prevCity} → …` : "Which city?"} label={`Day ${i + 1} city`} maxLength={200}
              className="text-[17px] font-bold leading-snug" />
          </div>
          <div className="no-print">
            <Menu label={`Day ${i + 1} options`} align="right" trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
              { label: "Move day up", icon: ArrowUp, onClick: () => setDays((ds) => move(ds, i, i - 1)), disabled: i === 0 },
              { label: "Move day down", icon: ArrowDown, onClick: () => setDays((ds) => move(ds, i, i + 1)), disabled: i === count - 1 },
              { label: "Insert a day after", icon: Plus, onClick: onInsertAfter },
              { label: "Duplicate day", icon: CopyPlus, onClick: duplicateDay },
              { label: "Put plan in time order", icon: SortAsc, onClick: () => setDay((x) => ({ ...x, entries: sortByTime(x.entries) })) },
              { label: "Delete day", icon: Trash2, onClick: removeDay, danger: true, disabled: count <= 1 },
            ]} />
          </div>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-surface2 px-3 py-2">
          <BedDouble className="mt-[3px] size-4 shrink-0 text-muted" aria-hidden />
          <AutoText value={d.hotel} onChange={(v) => setDay((x) => ({ ...x, hotel: v }))} placeholder="Where are you sleeping?" label={`Day ${i + 1} hotel`} maxLength={300} className="text-sm font-medium" />
        </div>
        <AutoText value={d.notes} onChange={(v) => setDay((x) => ({ ...x, notes: v }))} placeholder="Add a note for the day" label={`Day ${i + 1} notes`} maxLength={2000} className={cn("mt-2 text-sm text-muted", !d.notes && "no-print")} />
        {(spots > 0 || travel > 0 || route) && (
          <div className="no-print mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {spots > 0 && <span>{spots} place{spots === 1 ? "" : "s"}</span>}
            {travel > 0 && <span>{fmtDuration(travel)} travelling</span>}
            {route && <a href={route} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"><MapIcon className="size-3.5" />Map this day</a>}
          </div>
        )}
      </div>

      {/* RIGHT: a timeline, like a route on a map */}
      <div className="min-w-0 border-line px-3 pb-4 pt-4 sm:px-5 md:border-l">
        {d.entries.length === 0 && (
          <p className="no-print rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nothing planned for this day yet.</p>
        )}
        <ol className="relative">
          {d.entries.map((e, ei) => {
            const isLast = ei === d.entries.length - 1;
            if (e.kind === "activity") stopNo++;
            return (
              <li key={e.id} className="relative">
                {ei > 0 && <GapLine gap={showGaps ? gaps[ei] : null} onFix={(t) => setDay((x) => ({ ...x, entries: x.entries.map((y, k) => (k === ei ? { ...y, time: t } : y)) }))}
                  onInsertTravel={e.kind === "activity" && d.entries[ei - 1]?.kind === "activity" ? () => insertEntry(ei, "travel") : undefined} />}
                {e.kind === "activity"
                  ? <StopRow e={e} day={d} n={stopNo} color={color} isLast={isLast} suggestedStart={ei > 0 ? nextStart(d.entries[ei - 1]) : ""} first={ei === 0} last={isLast}
                      set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Activity) : y)) }))}
                      remove={() => setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) }))}
                      moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))}
                      insertTravelAfter={() => insertEntry(ei + 1, "travel")} />
                  : <TravelRow e={e} day={d} isLast={isLast} first={ei === 0} last={isLast}
                      set={(fn) => setDay((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? fn(y as Travel) : y)) }))}
                      remove={() => setDay((x) => ({ ...x, entries: x.entries.filter((y) => y.id !== e.id) }))}
                      moveBy={(dir) => setDay((x) => ({ ...x, entries: move(x.entries, ei, ei + dir) }))} />}
              </li>
            );
          })}
        </ol>
        <div className="no-print mt-3 flex flex-wrap gap-2 sm:pl-[6.75rem]">
          <button onClick={() => insertEntry(d.entries.length, "activity")} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-accentink hover:brightness-110"><Plus className="size-4" />Add a stop</button>
          <button onClick={() => insertEntry(d.entries.length, "travel")} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface2"><Navigation className="size-4" />Add travel</button>
          {!sorted && <button onClick={() => setDay((x) => ({ ...x, entries: sortByTime(x.entries) }))} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-warn hover:bg-warn/10"><SortAsc className="size-4" />Put in time order</button>}
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* Timeline grid: [time 5rem] [rail 28px] [content] [actions]         */
const ROW = "grid grid-cols-[4.4rem_24px_1fr_auto] gap-x-2 sm:grid-cols-[5rem_28px_1fr_auto] sm:gap-x-3";

/** The vertical line that joins stops, drawn in the rail column. */
function Rail({ dashed, hideBelow }: { dashed?: boolean; hideBelow?: boolean }) {
  if (hideBelow) return null;
  return <span aria-hidden className={cn("absolute bottom-0 left-1/2 top-0 -translate-x-1/2", dashed ? "border-l-2 border-dotted border-muted/50" : "w-0.5 bg-line")} />;
}

function GapLine({ gap, onFix, onInsertTravel }: { gap: Gap | null; onFix: (t: string) => void; onInsertTravel?: () => void }) {
  const { fmt } = useTrip();
  return (
    <div className={cn(ROW, "group/gap no-print min-h-5")}>
      <span />
      <span className="relative"><Rail /></span>
      <div className="flex min-h-5 flex-wrap items-center gap-2 py-0.5">
        {gap?.kind === "clash" && (
          <span className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-bad/10 px-2 py-1 text-xs font-semibold text-bad">
            <TriangleAlert className="size-3.5" />Starts {fmtDuration(gap.minutes)} before you arrive ({fmtTime(gap.at, fmt)})
            <button onClick={() => onFix(gap.at)} className="rounded-md bg-bad px-1.5 py-0.5 text-white hover:brightness-110 dark:text-bg">Move to {fmtTime(gap.at, fmt)}</button>
          </span>
        )}
        {gap?.kind === "tight" && <span className="inline-flex items-center gap-1 rounded-lg bg-warn/10 px-2 py-1 text-xs font-semibold text-warn"><Hourglass className="size-3.5" />Only {gap.minutes} min to change</span>}
        {gap?.kind === "free" && <span className="inline-flex items-center gap-1 text-xs text-muted"><Clock className="size-3.5" />{fmtDuration(gap.minutes)} free</span>}
        {onInsertTravel && (
          <button onClick={onInsertTravel} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-muted opacity-0 transition-opacity hover:bg-surface2 hover:text-ink focus:opacity-100 group-hover/gap:opacity-100">
            <Plus className="size-3" />travel here
          </button>
        )}
      </div>
      <span />
    </div>
  );
}

/* ================================================================== */

type RowProps<T> = { e: T; day: Day; first: boolean; last: boolean; isLast: boolean; set: (fn: (x: T) => T) => void; remove: () => void; moveBy: (dir: -1 | 1) => void };

function StopRow({ e, day, n, color, isLast, first, last, set, remove, moveBy, insertTravelAfter, suggestedStart }: RowProps<Activity> & { n: number; color: string; insertTravelAfter: () => void; suggestedStart: string }) {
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
    <div className={cn(ROW, "group/entry")}>
      <div className="flex flex-col items-end pt-1 text-right">
        <TimeField value={e.time} onChange={(v) => set((x) => ({ ...x, time: v }))} label="Start time" format={fmt} className="text-right text-sm font-semibold" suggested={e.time ? "" : suggestedStart} />
        <TimeField value={e.endTime} onChange={(v) => set((x) => ({ ...x, endTime: v }))} label="End time" format={fmt} placeholder="end"
          className={cn("text-right text-xs text-muted", !e.endTime && "no-print opacity-0 focus:opacity-100 group-hover/entry:opacity-100")} />
      </div>

      <div className="relative flex justify-center">
        <Rail hideBelow={isLast} />
        <span className="relative mt-1 grid size-7 place-items-center rounded-full text-xs font-bold text-white ring-4 ring-surface" style={{ background: color }}>{n}</span>
      </div>

      <div className="min-w-0 pb-3 pt-0.5">
        <input
          data-focus={`title-${e.id}`} value={e.title} onChange={(ev) => set((x) => ({ ...x, title: ev.target.value }))} maxLength={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
              ev.preventDefault();
              if (e.items.length) document.querySelector<HTMLElement>(`[data-focus="item-${e.items[0].id}"]`)?.focus();
              else addItem(-1);
            }
          }}
          placeholder="Where to?" aria-label="Stop name" className={cn(cell, "text-base font-bold")}
        />
        {e.notes || noteOpen ? (
          <AutoText value={e.notes} onChange={(v) => set((x) => ({ ...x, notes: v }))} placeholder="Notes" label="Stop notes" maxLength={2000}
            autoFocus={noteOpen && !e.notes} onBlur={() => setNoteOpen(false)} className="text-sm text-muted" />
        ) : null}
        {e.items.length > 0 && (
          <ul className="mt-1 space-y-px">
            {e.items.map((it, idx) => (
              <ItemRow key={it.id} it={it} near={near}
                onChange={(p) => setItem(it.id, p)}
                onEnter={() => addItem(idx)}
                onRemove={() => removeItem(idx)}
              />
            ))}
          </ul>
        )}
        <button onClick={() => addItem(e.items.length - 1)} className="no-print mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-muted hover:bg-surface2 hover:text-ink">
          <Plus className="size-3" />Add a place
        </button>
      </div>

      <div className="no-print pt-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
        <Menu label="Stop options" trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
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

function ItemRow({ it, near, onChange, onEnter, onRemove }: {
  it: Item; near: string; onChange: (p: Partial<Item>) => void; onEnter: () => void; onRemove: () => void;
}) {
  const { cur } = useTrip();
  const [noteOpen, setNoteOpen] = useState(false);
  return (
    <li className="group/item rounded-lg hover:bg-surface2/60 focus-within:bg-surface2/60">
      <div className="flex items-center gap-1.5 pl-1.5">
        <span className={cn("size-1.5 shrink-0 rounded-full", it.optional ? "border border-muted" : "bg-ink/40")} aria-hidden />
        <AutoWidth focusKey={`item-${it.id}`} value={it.text} onChange={(v) => onChange({ text: v })} placeholder="Place to visit" label="Place" max={300}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.nativeEvent.isComposing) { ev.preventDefault(); onEnter(); }
            if (ev.key === "Backspace" && !it.text) { ev.preventDefault(); onRemove(); }
          }}
          className={cn("min-w-0 shrink text-[15px]", it.optional && "text-muted")} />
        {it.optional && <span className="shrink-0 rounded-md bg-surface2 px-1.5 py-0.5 text-[11px] font-semibold text-muted">if time</span>}
        <MoneyField value={it.cost} onChange={(v) => onChange({ cost: v })} currency={cur}
          className={cn("w-[4.5rem] shrink-0 text-left text-sm text-muted", it.cost == null && "no-print hidden group-focus-within/item:block sm:block sm:opacity-0 sm:focus:opacity-100 sm:group-hover/item:opacity-100 sm:group-focus-within/item:opacity-100")} />
        {/* phones: tools show only on the place being edited, so names keep the full width */}
        <div className="no-print ml-auto hidden shrink-0 transition-opacity group-focus-within/item:flex sm:flex sm:opacity-0 sm:group-focus-within/item:opacity-100 sm:group-hover/item:opacity-100">
          <IconBtn label={it.optional ? "Make it a must-do" : "Only if there's time"} onClick={() => onChange({ optional: !it.optional })} active={it.optional}><CircleHelp className="size-3.5" /></IconBtn>
          {it.text.trim()
            ? <a href={mapsSearch(it.text, near)} target="_blank" rel="noreferrer" aria-label="Open in Google Maps" title="Open in Google Maps" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface hover:text-ink"><MapPin className="size-3.5" /></a>
            : <span className="size-7" />}
          <IconBtn label="Add a detail" onClick={() => setNoteOpen(true)} disabled={!!it.note}><StickyNote className="size-3.5" /></IconBtn>
          <IconBtn label="Remove place" onClick={onRemove} danger><X className="size-3.5" /></IconBtn>
        </div>
      </div>
      {(it.note || noteOpen) && (
        <div className="pb-1 pl-6">
          <AutoText value={it.note} onChange={(v) => onChange({ note: v })} placeholder="A detail (opening hours, what to see…)" label="Place detail" maxLength={1000}
            autoFocus={noteOpen && !it.note} onBlur={() => setNoteOpen(false)} className="text-xs text-muted" />
        </div>
      )}
    </li>
  );
}

/* ================================================================== */

function TravelRow({ e, day, isLast, first, last, set, remove, moveBy }: RowProps<Travel>) {
  const { fmt, cur } = useTrip();
  const arrive = travelArrive(e);
  const mins = travelMinutes(e);
  // A brand-new ride opens for editing; after that it reads as one tidy line (click it to edit).
  const [editing, setEditing] = useState(!e.to && !e.from);
  const gm = mapsDirections(withNear(e.from, day), withNear(e.to, day), e.mode);
  const upd = (p: Partial<Travel>) => set((x) => ({ ...x, ...p }));

  return (
    <div className={cn(ROW, "group/entry")}>
      <div className="pt-2 text-right">
        <TimeField value={e.time} onChange={(v) => upd({ time: v })} label="Departure time" format={fmt} placeholder="leave" className="text-right text-sm text-muted" />
      </div>

      <div className="relative flex justify-center">
        <Rail dashed hideBelow={isLast} />
        <span className="relative mt-1.5 grid size-7 place-items-center rounded-full border border-line bg-surface text-muted ring-4 ring-surface"><ModeIcon mode={e.mode} className="size-3.5" /></span>
      </div>

      <div className="min-w-0 pb-3 pt-1">
        {!editing ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <button onClick={() => setEditing(true)} className="group/sum inline-flex min-w-0 flex-wrap items-center gap-x-1.5 rounded-lg px-1.5 py-1 text-left hover:bg-surface2" title="Edit this ride">
              <span className="font-semibold">{MODE_LABEL[e.mode]}</span>
              {mins != null ? <span className="font-semibold">{fmtDuration(mins)}</span> : <span className="font-semibold text-accent">add time</span>}
              <span className="text-muted">{[e.from, e.to].filter(Boolean).join(" → ")}</span>
              {arrive && <span className="text-muted">· arrive {fmtTime(arrive, fmt)}</span>}
              {e.service && <span className="text-muted">· {e.service}</span>}
              {e.cost != null && <span className="text-muted">· {fmtMoney(e.cost, cur)}</span>}
              <Pencil className="size-3 text-muted opacity-0 group-hover/sum:opacity-100" aria-hidden />
            </button>
            <BookedToggle booked={e.booked} onChange={(b) => upd({ booked: b })} />
            {gm && <a href={gm} target="_blank" rel="noreferrer" className="no-print inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-accent hover:underline"><Navigation className="size-3" />Route</a>}
            {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="no-print inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-accent hover:underline"><ExternalLink className="size-3" />Booking</a>}
            {e.notes && <p className="w-full whitespace-pre-line px-1.5 text-xs text-muted">{e.notes}</p>}
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
              <label className="relative inline-flex items-center">
                <span className="pointer-events-none absolute left-2 text-muted" aria-hidden><ModeIcon mode={e.mode} className="size-3.5" /></span>
                <select value={e.mode} onChange={(ev) => upd({ mode: ev.target.value as TravelMode })} aria-label="How are you travelling?"
                  className="h-9 cursor-pointer appearance-none rounded-lg border border-line bg-surface pl-7 pr-7 font-semibold focus:border-accent focus:outline-none">
                  {TRAVEL_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-muted" />
              </label>
              <span className="text-muted">from</span>
              <AutoWidth focusKey={`from-${e.id}`} value={e.from} onChange={(v) => upd({ from: v })} placeholder="where" label="From" className="font-semibold" />
              <span className="text-muted">to</span>
              <AutoWidth focusKey={`to-${e.id}`} value={e.to} onChange={(v) => upd({ to: v })} placeholder="where" label="To" className="font-semibold" />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="inline-flex items-center gap-1.5"><span className="text-muted">Takes</span>
                <DurationField value={e.minutes} onChange={(v) => upd({ minutes: v })} suggested={e.minutes == null ? mins : null} className="font-semibold" /></label>
              <label className="inline-flex items-center gap-1.5"><span className="text-muted">Arrive</span>
                <TimeField value={e.arrive} onChange={(v) => upd({ arrive: v })} label="Arrival time" format={fmt} suggested={!e.arrive ? arrive : ""} placeholder="time" className="font-semibold" /></label>
              {gm && <a href={gm} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"><Navigation className="size-3.5" />Check time on Google Maps</a>}
            </div>
            <div className="mt-3 grid gap-x-4 gap-y-2 border-t border-line pt-3 text-sm sm:grid-cols-2">
              <Field label="Bus / train"><input value={e.service} onChange={(ev) => upd({ service: ev.target.value })} placeholder="e.g. JR Hida 3" maxLength={200} aria-label="Bus or train" className={cell} /></Field>
              <Field label="Cost"><MoneyField value={e.cost} onChange={(v) => upd({ cost: v })} currency={cur} className="w-28 text-left" /></Field>
              <Field label="Booking link"><input value={e.link} onChange={(ev) => upd({ link: ev.target.value.trim() })} placeholder="https://…" maxLength={2000} aria-label="Booking link" inputMode="url"
                className={cn(cell, e.link && !/^https?:\/\//i.test(e.link) && "!border-bad")} /></Field>
              <Field label="Book before"><input type="date" value={e.bookBy} onChange={(ev) => upd({ bookBy: ev.target.value })} aria-label="Book before" className={cn(cell, "w-auto")} /></Field>
              <div className="sm:col-span-2"><Field label="Notes"><AutoText value={e.notes} onChange={(v) => upd({ notes: v })} placeholder="Platform, transfers, timetable…" label="Travel notes" maxLength={2000} /></Field></div>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <BookedToggle booked={e.booked} onChange={(b) => upd({ booked: b })} />
              <button onClick={() => setEditing(false)} className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg bg-ink px-3 text-xs font-semibold text-bg hover:opacity-90"><Check className="size-3.5" />Done</button>
            </div>
          </div>
        )}
      </div>

      <div className="no-print pt-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
        <Menu label="Travel options" trigger={<span className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink"><MoreHorizontal className="size-4" /></span>} items={[
          { label: "Edit this ride", icon: Pencil, onClick: () => setEditing(true) },
          { label: "Swap from and to", icon: SortAsc, onClick: () => upd({ from: e.to, to: e.from }) },
          { label: "Move up", icon: ArrowUp, onClick: () => moveBy(-1), disabled: first },
          { label: "Move down", icon: ArrowDown, onClick: () => moveBy(1), disabled: last },
          { label: "Remove this ride", icon: Trash2, onClick: remove, danger: true },
        ]} />
      </div>
    </div>
  );
}

function BookedToggle({ booked, onChange }: { booked: boolean; onChange: (b: boolean) => void }) {
  return (
    <button onClick={() => onChange(!booked)} aria-pressed={booked} title={booked ? "Mark as not booked" : "Mark as booked"}
      className={cn("no-print inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors",
        booked ? "bg-good/12 text-good" : "border border-dashed border-line text-muted hover:border-ink/30 hover:text-ink")}>
      {booked ? <><Check className="size-3.5" />Booked</> : "Not booked"}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex items-center gap-2"><span className="w-24 shrink-0 text-xs font-medium text-muted">{label}</span><span className="min-w-0 flex-1">{children}</span></label>;
}

/** Help Google Maps with short names ("Hotel", "Ropeway") by adding the day's city. */
function withNear(place: string, day: Day) {
  const near = baseCity(day.city);
  const p = place.trim();
  if (!p || !near || p.toLowerCase().includes(near.toLowerCase()) || p.split(/\s+/).length > 3) return p;
  return `${p}, ${near}`;
}
