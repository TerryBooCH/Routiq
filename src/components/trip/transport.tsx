"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Clock, ExternalLink, Navigation, Plus, Ticket, Wallet } from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Travel, MODE_LABEL, baseCity, dayDate, daysBetween, fmtDay, fmtDuration, fmtMoney, fmtTime, mapsDirections, newTravel, todayLocal, travelArrive, travelMinutes,
} from "@/lib/itinerary";
import { Check, MoneyField, cell } from "@/components/fields";
import { useTrip } from "./context";
import { ModeIcon } from "@/components/mode-icon";

type Leg = { t: Travel; day: number };

export function TransportTab() {
  const { trip, setDays, fmt, cur, goToDay, defaultMode } = useTrip();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const today = useMemo(() => todayLocal(), []);

  const legs: Leg[] = trip.days.flatMap((d, i) => d.entries.flatMap((e) => (e.kind === "travel" ? [{ t: e, day: i }] : [])));
  const booked = legs.filter((l) => l.t.booked).length;
  const total = legs.reduce((n, l) => n + (l.t.cost ?? 0), 0);
  const mins = legs.reduce((n, l) => n + (travelMinutes(l.t) ?? 0), 0);
  const longest = legs.reduce<Leg | null>((a, l) => ((travelMinutes(l.t) ?? 0) > (a ? travelMinutes(a.t) ?? 0 : -1) ? l : a), null);
  const shown = onlyOpen ? legs.filter((l) => !l.t.booked) : legs;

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
        <Card icon={<Ticket className="size-4" />} label="Rides booked">
          <div className="flex items-baseline gap-1"><span className="font-display text-2xl">{booked}</span><span className="text-muted">/ {legs.length}</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-good transition-[width] duration-300" style={{ width: `${legs.length ? (booked / legs.length) * 100 : 0}%` }} /></div>
        </Card>
        <Card icon={<Clock className="size-4" />} label="Time on the move"><span className="font-display text-2xl">{mins ? fmtDuration(mins) : "Not set"}</span></Card>
        <Card icon={<Wallet className="size-4" />} label="Spent on getting around"><span className="font-display text-2xl">{total ? fmtMoney(total, cur) : "Not set"}</span></Card>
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

      <div className="flex items-center justify-between">
        <h2 className="text-xl">Every ride</h2>
        <label className="flex items-center gap-2 text-sm text-muted"><Check checked={onlyOpen} onChange={setOnlyOpen} label="Only show rides not booked yet" />Only not booked yet</label>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-surface2/70 text-left text-sm font-bold text-muted">
            <tr>
              <th className="px-3 py-2.5">Day</th><th className="px-2 py-2.5">Time</th><th className="px-2 py-2.5">Route</th><th className="px-2 py-2.5">Takes</th>
              <th className="px-2 py-2.5">Bus / train</th><th className="px-2 py-2.5 text-right">Cost</th><th className="px-2 py-2.5">Book before</th><th className="px-2 py-2.5">Link</th><th className="px-3 py-2.5 text-center">Booked</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ t, day }, k) => {
              const arr = travelArrive(t);
              const gm = mapsDirections(t.from, t.to, t.mode);
              const due = t.bookBy && !t.booked ? daysBetween(today, t.bookBy) : null;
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
                  <td className="px-2 py-1 text-right"><MoneyField value={t.cost} onChange={(v) => upd(t.id, { cost: v })} currency={cur} /></td>
                  <td className="px-2 py-1">
                    <input type="date" value={t.bookBy} onChange={(e) => upd(t.id, { bookBy: e.target.value })} aria-label="Book by" className={cn(cell, "w-auto", due != null && due < 0 && "text-bad", due != null && due >= 0 && due <= 7 && "text-warn")} />
                  </td>
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1">
                      <input value={t.link} onChange={(e) => upd(t.id, { link: e.target.value.trim() })} placeholder="https://…" maxLength={2000} aria-label="Booking link" className={cn(cell, "w-36", t.link && !/^https?:\/\//i.test(t.link) && "!border-bad")} />
                      {/^https?:\/\//i.test(t.link) && <a href={t.link} target="_blank" rel="noreferrer" className="text-accent" aria-label="Open booking link"><ExternalLink className="size-3.5" /></a>}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center"><span className="inline-flex"><Check checked={t.booked} onChange={(v) => upd(t.id, { booked: v })} label="Booked" /></span></td>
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
