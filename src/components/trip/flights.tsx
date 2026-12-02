"use client";
import { useState } from "react";
import { ChevronDown, Plane, PlaneLanding, PlaneTakeoff, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/client/api";
import { type Flight, dayDate, fmtDay, fmtTime, newFlight } from "@/lib/itinerary";
import { AutoText, TimeField, cell } from "@/components/fields";
import { useTrip } from "./context";

/** "Flight there" (before day 1) or "Flight home" (after the last day): kept apart from the daily plan. */
export function FlightsSection({ leg }: { leg: Flight["leg"] }) {
  const { trip, setExtras, focus, withUndo } = useTrip();
  const all = trip.extras.flights ?? [];
  const mine = all.filter((f) => f.leg === leg);
  const title = leg === "out" ? "Flight there" : "Flight home";
  const Icon = leg === "out" ? PlaneTakeoff : PlaneLanding;
  // airline / flight no. / booking ref / notes stay folded away until used, so an empty flight is one short row
  const [openDetails, setOpenDetails] = useState<Set<string>>(() => new Set());
  // phones: a filled-in flight shows as one summary line; tap it to edit (new and half-filled ones open as a form)
  const [editing, setEditing] = useState<Set<string>>(() => new Set());
  const { fmt } = useTrip();
  const when = (d: string, t: string) => [d ? fmtDay(new Date(`${d}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short" }) : "", t ? fmtTime(t, fmt) : ""].filter(Boolean).join(" ");

  const iso = (i: number) => dayDate(trip.startDate, i)?.toISOString().slice(0, 10) ?? "";
  const add = () => {
    const prev = mine.at(-1);
    const date = leg === "out" ? iso(0) : iso(Math.max(0, trip.days.length - 1));
    // a connection starts where the last flight landed
    const f = newFlight(leg, prev ? { airline: prev.airline, from: prev.to, departDate: prev.arriveDate || prev.departDate } : { departDate: date });
    focus(prev ? `flight-no-${f.id}` : `flight-from-${f.id}`);
    if (prev) setOpenDetails((o) => new Set(o).add(f.id));
    setEditing((o) => new Set(o).add(f.id));
    setExtras((x) => ({ ...x, flights: [...(x.flights ?? []), f] }));
  };
  const upd = (id: string, p: Partial<Flight>) => setExtras((x) => ({ ...x, flights: (x.flights ?? []).map((f) => (f.id === id ? { ...f, ...p } : f)) }));
  const remove = (id: string) => { withUndo("a flight"); setExtras((x) => ({ ...x, flights: (x.flights ?? []).filter((f) => f.id !== id) })); };

  if (!mine.length) {
    return (
      <button onClick={add} className="no-print flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/60 py-3 text-sm font-bold text-accent hover:border-accent hover:bg-surface">
        <Icon className="size-4" />Add your {leg === "out" ? "flight there" : "flight home"}
      </button>
    );
  }

  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex items-center gap-2 border-b border-line bg-surface2/70 px-4 py-2.5 text-sm font-bold text-muted">
        <Icon className="size-4 text-accent" />{title}
      </div>
      <ol>
        {mine.map((f, k) => {
          const folded = !editing.has(f.id) && !!f.from.trim() && !!f.to.trim();
          return (
          <li key={f.id} className={cn("group/flight px-4 py-3", k > 0 && "border-t border-dashed border-line")}>
            {folded && (
              <button type="button" onClick={() => setEditing((o) => new Set(o).add(f.id))} className="flex w-full items-start gap-2 text-left sm:hidden" aria-label={`Edit flight ${f.from} to ${f.to}`}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug">{f.from} → {f.to}</span>
                  <span className="block text-sm text-muted">{[when(f.departDate, f.departTime), when(f.arriveDate && f.arriveDate !== f.departDate ? f.arriveDate : "", f.arriveTime)].filter(Boolean).join(" → ") || "Add times"}{f.number && ` · ${f.number}`}</span>
                </span>
                <ChevronDown className="mt-1 size-4 shrink-0 text-muted" aria-hidden />
              </button>
            )}
            <div className={cn("flex items-start gap-3", folded && "max-sm:hidden")}>
              <Plane className="mt-1.5 hidden size-4 shrink-0 text-sage sm:block" aria-hidden />
              <div className="grid min-w-0 flex-1 gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_1fr_1fr]">
                <Lbl label="From"><input data-focus={`flight-from-${f.id}`} value={f.from} onChange={(e) => upd(f.id, { from: e.target.value })} placeholder="e.g. Singapore Changi T2" maxLength={200} aria-label="Flying from" className={cn(cell, "font-semibold")} /></Lbl>
                <Lbl label="To"><input value={f.to} onChange={(e) => upd(f.id, { to: e.target.value })} placeholder="e.g. Kansai International T1" maxLength={200} aria-label="Flying to" className={cn(cell, "font-semibold")} /></Lbl>
                <Lbl label="Departs"><When date={f.departDate} time={f.departTime} onDate={(v) => upd(f.id, { departDate: v })} onTime={(v) => upd(f.id, { departTime: v })} what="Departure" /></Lbl>
                <Lbl label="Arrives"><When date={f.arriveDate} time={f.arriveTime} onDate={(v) => upd(f.id, { arriveDate: v })} onTime={(v) => upd(f.id, { arriveTime: v })} what="Arrival" /></Lbl>
                {f.airline || f.number || f.bookingRef || f.notes || openDetails.has(f.id) ? (<>
                <Lbl label="Airline"><input value={f.airline} onChange={(e) => upd(f.id, { airline: e.target.value })} placeholder="e.g. Singapore Airlines" maxLength={100} aria-label="Airline" className={cell} /></Lbl>
                <Lbl label="Flight no."><input data-focus={`flight-no-${f.id}`} value={f.number} onChange={(e) => upd(f.id, { number: e.target.value.toUpperCase() })} placeholder="e.g. SQ 618" maxLength={40} aria-label="Flight number" className={cell} /></Lbl>
                <Lbl label="Booking ref"><input value={f.bookingRef} onChange={(e) => upd(f.id, { bookingRef: e.target.value.toUpperCase() })} placeholder="e.g. 6XK2PL" maxLength={60} aria-label="Booking reference" className={cn(cell, "font-mono tracking-wide")} /></Lbl>
                <Lbl label="Notes"><AutoText value={f.notes} onChange={(v) => upd(f.id, { notes: v })} placeholder="Seats, baggage, terminal…" label="Flight notes" maxLength={2000} className="text-sm" /></Lbl>
                </>) : (
                  <button type="button" onClick={() => { setOpenDetails((o) => new Set(o).add(f.id)); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus="flight-no-${f.id}"]`)?.focus()); }}
                    className="no-print inline-flex items-center gap-1 justify-self-start rounded-lg px-1.5 py-1 text-xs font-semibold text-muted hover:bg-surface2 hover:text-ink sm:col-span-2 lg:col-span-4">
                    <Plus className="size-3.5" />Flight no., airline, booking ref &amp; notes
                  </button>
                )}
              </div>
              <button onClick={() => remove(f.id)} aria-label="Remove this flight" title="Remove this flight"
                className="no-print grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-bad/10 hover:text-bad sm:opacity-0 sm:group-focus-within/flight:opacity-100 sm:group-hover/flight:opacity-100">
                <Trash2 className="size-4" />
              </button>
            </div>
            {!folded && editing.has(f.id) && f.from.trim() && f.to.trim() && (
              <button type="button" onClick={() => setEditing((o) => { const n = new Set(o); n.delete(f.id); return n; })}
                className="no-print mt-2 h-9 w-full rounded-lg bg-surface2 text-sm font-semibold sm:hidden">Done</button>
            )}
          </li>
          );
        })}
      </ol>
      <button onClick={add} className="no-print flex w-full items-center justify-center gap-1.5 border-t border-line py-2.5 text-sm font-semibold text-accent hover:bg-surface2/60">
        <Plus className="size-4" />Add a connecting flight
      </button>
    </section>
  );
}

function Lbl({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0"><span className="mb-0.5 block text-xs font-semibold text-muted">{label}</span>{children}</label>;
}

function When({ date, time, onDate, onTime, what }: { date: string; time: string; onDate: (v: string) => void; onTime: (v: string) => void; what: string }) {
  const { fmt } = useTrip();
  return (
    <span className="flex items-center gap-2">
      <input type="date" value={date} onChange={(e) => onDate(e.target.value)} aria-label={`${what} date`} className={cn(cell, "w-auto")} />
      <TimeField value={time} onChange={onTime} label={`${what} time`} format={fmt} placeholder="time" className="w-[5.75rem] font-semibold" />
    </span>
  );
}
