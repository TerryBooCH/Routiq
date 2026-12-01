"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Clock, ExternalLink, Loader2, Navigation, Plus, Search, Ticket, Wallet } from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Travel, MODE_LABEL, baseCity, dayDate, daysBetween, fmtDay, fmtDuration, fmtMoney, fmtTime, mapsDirections, needsBooking, newTravel, todayLocal, travelArrive, travelMinutes,
} from "@/lib/itinerary";
import { Check, MoneyField, cell } from "@/components/fields";
import { useTrip } from "./context";
import { ModeIcon } from "@/components/mode-icon";
import { FareButton, lookupFare } from "./fare";

type Leg = { t: Travel; day: number };

export function TransportTab() {
  const { trip, setDays, fmt, cur, goToDay, defaultMode, fareLookup } = useTrip();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [finding, setFinding] = useState<{ done: number; of: number; found: number } | null>(null);
  const today = useMemo(() => todayLocal(), []);

  const legs: Leg[] = trip.days.flatMap((d, i) => d.entries.flatMap((e) => (e.kind === "travel" ? [{ t: e, day: i }] : [])));
  const bookable = legs.filter((l) => needsBooking(l.t));
  const booked = bookable.filter((l) => l.t.booked).length;
  const total = legs.reduce((n, l) => n + (l.t.cost ?? 0), 0);
  const mins = legs.reduce((n, l) => n + (travelMinutes(l.t) ?? 0), 0);
  const longest = legs.reduce<Leg | null>((a, l) => ((travelMinutes(l.t) ?? 0) > (a ? travelMinutes(a.t) ?? 0 : -1) ? l : a), null);
  const shown = onlyOpen ? bookable.filter((l) => !l.t.booked) : legs;
  const isoDay = (i: number) => dayDate(trip.startDate, i)?.toISOString().slice(0, 10) ?? "";
  const fareQ = (l: Leg) => ({ kind: "ride" as const, from: l.t.from, to: l.t.to, mode: MODE_LABEL[l.t.mode], service: l.t.service, city: baseCity(trip.days[l.day].city) });
  const noFare = legs.filter((l) => l.t.cost == null && l.t.mode !== "walk" && l.t.from.trim() && l.t.to.trim());

  /** Look up every missing adult fare, one at a time. */
  const findAll = async () => {
    const todo = noFare.slice();
    let found = 0;
    setFinding({ done: 0, of: todo.length, found: 0 });
    for (const [k, l] of todo.entries()) {
      try {
        const r = await lookupFare({ ...fareQ(l), date: isoDay(l.day), currency: cur });
        if (r.found) { found++; upd(l.t.id, { cost: r.amount, costSource: r.sources[0]?.url ?? "" }); }
      } catch { /* keep going */ }
      setFinding({ done: k + 1, of: todo.length, found });
    }
    setTimeout(() => setFinding(null), 4000);
  };

  const upd = (id: string, p: Partial<Travel>) =>
    setDays((ds) => ds.map((d) => ({ ...d, entries: d.entries.map((e) => (e.id === id && e.kind === "travel" ? { ...e, ...p } : e)) })));

  // city changes between days that have no travel leg yet
  const missing = trip.days.flatMap((d, i) => {
    if (i === 0) return [];
    const a = baseCity(trip.days[i - 1].city), b = baseCity(d.city);
    if (!a || !b || a === b) return [];
    const hasLeg = d.entries.some((e) => e.kind === "travel" && (e.to.toLowerCase().includes(b.toLowerCase()) || e.from.toLowerCase().includes(a.toLowerCase())));
    return hasLeg ? [] : [{ day: i, from: a, to: b }];
  });

  if (!legs.length && !missing.length) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center">
        <Ticket className="mx-auto size-7 text-accent" />
        <h2 className="mt-3 text-xl">No rides yet</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted">Add “Travel” rows in the itinerary (flights, trains, buses, walks). They all show up here with times, costs and what still needs booking.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card icon={<Ticket className="size-4" />} label="Tickets booked">
          {bookable.length ? <>
            <div className="flex items-baseline gap-1"><span className="font-display text-2xl">{booked}</span><span className="text-muted">/ {bookable.length}</span></div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-good transition-[width] duration-300" style={{ width: `${(booked / bookable.length) * 100}%` }} /></div>
          </> : <span className="font-display text-2xl">Nothing to book</span>}
          {legs.length > bookable.length && <span className="mt-1 block text-xs text-muted">{legs.length - bookable.length} just turn up (no booking)</span>}
        </Card>
        <Card icon={<Clock className="size-4" />} label="Time on the move"><span className="font-display text-2xl">{mins ? fmtDuration(mins) : "Not set"}</span></Card>
        <Card icon={<Wallet className="size-4" />} label="Getting around (adult fares)"><span className="font-display text-2xl">{total ? fmtMoney(total, cur) : "Not set"}</span>
          {noFare.length > 0 && <span className="mt-1 block text-xs text-muted">{noFare.length} ride{noFare.length === 1 ? "" : "s"} without a fare</span>}</Card>
        <Card icon={<ArrowRight className="size-4" />} label="Longest ride">
          <span className="block truncate font-display text-2xl">{longest && travelMinutes(longest.t) ? `${fmtDuration(travelMinutes(longest.t))}` : "Not set"}</span>
          {longest && travelMinutes(longest.t) ? <span className="block truncate text-xs text-muted">{[longest.t.from, longest.t.to].filter(Boolean).join(" → ")}</span> : null}
        </Card>
      </div>

      {missing.length > 0 && (
        <div className="rounded-2xl border border-warn/30 bg-warn/8 p-4">
          <p className="text-sm font-medium text-warn">City changes without a travel leg</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {missing.map((m) => (
              <li key={m.day}>
                <button onClick={() => {
                  const leg = { ...newTravel("", m.from, defaultMode), to: m.to };
                  setDays((ds) => ds.map((d, i) => (i === m.day ? { ...d, entries: [leg, ...d.entries] } : d)));
                  goToDay(m.day);
                }} title="Add this travel leg to the start of that day" className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-sm font-semibold ring-1 ring-line hover:ring-warn">
                  {fmtDay(dayDate(trip.startDate, m.day), { day: "numeric", month: "short" }) || `Day ${m.day + 1}`}: {m.from} → {m.to}<Plus className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl">Every ride</h2>
        <div className="flex flex-wrap items-center gap-3">
          {fareLookup && (noFare.length > 0 || finding) && (
            <button onClick={() => void findAll()} disabled={!!finding} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-3 text-sm font-bold text-accent ring-1 ring-line hover:ring-accent disabled:opacity-60">
              {finding && finding.done < finding.of ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
              {finding ? (finding.done < finding.of ? `Searching ${finding.done + 1} of ${finding.of}…` : `Found ${finding.found} of ${finding.of}`) : `Find ${noFare.length} missing adult fare${noFare.length === 1 ? "" : "s"}`}
            </button>
          )}
          <label className="flex items-center gap-2 text-sm text-muted"><Check checked={onlyOpen} onChange={setOnlyOpen} label="Only show tickets still to book" />Only still to book</label>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-surface2/70 text-left text-sm font-bold text-muted">
            <tr>
              <th className="px-3 py-2.5">Day</th><th className="px-2 py-2.5">Time</th><th className="px-2 py-2.5">Route</th><th className="px-2 py-2.5">Takes</th>
              <th className="px-2 py-2.5">Bus / train</th><th className="px-2 py-2.5 text-right">Adult fare</th><th className="px-2 py-2.5">Book before</th><th className="px-2 py-2.5">Link</th><th className="px-3 py-2.5">Booking</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ t, day }, k) => {
              const arr = travelArrive(t);
              const gm = mapsDirections(t.from, t.to, t.mode);
              const needs = needsBooking(t);
              const due = needs && t.bookBy && !t.booked ? daysBetween(today, t.bookBy) : null;
              const newDay = k === 0 || shown[k - 1].day !== day;
              return (
                <tr key={t.id} className={cn("align-top", newDay && k > 0 && "border-t border-line", t.booked && "bg-good/[0.04]")}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {newDay && <button onClick={() => goToDay(day)} className="text-left hover:text-accent">
                      <span className="block font-medium">{fmtDay(dayDate(trip.startDate, day), { weekday: "short", day: "numeric", month: "short" }) || `Day ${day + 1}`}</span>
                      <span className="block max-w-36 truncate text-xs text-muted">{trip.days[day].city}</span>
                    </button>}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap tabular-nums">{fmtTime(t.time, fmt) || "No time"}{arr && <span className="text-muted"> → {fmtTime(arr, fmt)}</span>}</td>
                  <td className="min-w-60 px-2 py-2">
                    <span className="mr-1.5 inline-flex translate-y-0.5 text-sage"><ModeIcon mode={t.mode} /></span>
                    <span className="font-medium">{[t.from, t.to].filter(Boolean).join(" → ") || MODE_LABEL[t.mode]}</span>
                    {gm && <a href={gm} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex translate-y-0.5 text-accent" title="Check on Google Maps" aria-label="Check on Google Maps"><Navigation className="size-3.5" /></a>}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap text-muted">{fmtDuration(travelMinutes(t)) || "?"}</td>
                  <td className="px-2 py-1"><input value={t.service} onChange={(e) => upd(t.id, { service: e.target.value })} placeholder="Add" maxLength={200} aria-label="Bus or train" className={cn(cell, "min-w-32")} /></td>
                  <td className="px-2 py-1 text-right"><div className="flex items-center justify-end">
                    {t.cost == null && t.mode !== "walk" && <FareButton compact query={fareQ({ t, day })} date={isoDay(day)} onFound={(amount, source) => upd(t.id, { cost: amount, costSource: source })} />}
                    <MoneyField value={t.cost} onChange={(v) => upd(t.id, { cost: v, costSource: "" })} currency={cur} label="Adult fare" />
                    {t.costSource && <a href={t.costSource} target="_blank" rel="noreferrer" className="ml-1 text-accent" aria-label="Where this fare came from" title="Where this fare came from"><ExternalLink className="size-3.5" /></a>}
                  </div></td>
                  <td className="px-2 py-1">
                    {needs && !t.booked && <input type="date" value={t.bookBy} onChange={(e) => upd(t.id, { bookBy: e.target.value })} aria-label="Book by" className={cn(cell, "w-auto", due != null && due < 0 && "text-bad", due != null && due >= 0 && due <= 7 && "text-warn")} />}
                  </td>
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1">
                      <input value={t.link} onChange={(e) => upd(t.id, { link: e.target.value.trim() })} placeholder="https://…" maxLength={2000} aria-label="Booking link" className={cn(cell, "w-36", t.link && !/^https?:\/\//i.test(t.link) && "!border-bad")} />
                      {/^https?:\/\//i.test(t.link) && <a href={t.link} target="_blank" rel="noreferrer" className="text-accent" aria-label="Open booking link"><ExternalLink className="size-3.5" /></a>}
                    </div>
                  </td>
                  <td className="px-3 py-1">
                    <select value={t.booked ? "booked" : needs ? "need" : "none"} aria-label="Booking"
                      onChange={(e) => upd(t.id, e.target.value === "booked" ? { booked: true, needsBooking: true } : e.target.value === "need" ? { booked: false, needsBooking: true } : { booked: false, needsBooking: false, bookBy: "" })}
                      className={cn(cell, "w-auto cursor-pointer font-semibold", t.booked ? "text-good" : needs ? "text-warn" : "text-muted")}>
                      <option value="need">Book ahead</option><option value="booked">Booked</option><option value="none">No booking needed</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {total > 0 && (
            <tfoot className="border-t border-line text-sm">
              <tr><td colSpan={5} className="px-3 py-2.5 text-right text-muted">Total</td><td className="px-2 py-2.5 text-right font-semibold tabular-nums">{fmtMoney(total, cur)}</td><td colSpan={3} /></tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-sm text-muted">Tip: “Check on Google Maps” opens the route. Read off how long it takes and type it into the ride (like <b>1h20</b>). The arrival time and any clashes update by themselves.</p>
    </div>
  );
}

function Card({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">{icon}{label}</div>
      {children}
    </div>
  );
}
