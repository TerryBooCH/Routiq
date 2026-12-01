"use client";
import { CircleHelp, Minus, Plus, Ticket, Users, Wallet } from "lucide-react";
import { cn } from "@/lib/client/api";
import { NOT_A_PLACE } from "./lookups";
import { baseCity, dayDate, fmtDay, fmtMoney } from "@/lib/itinerary";
import { useTrip } from "./context";

/** Everything the trip costs: entry prices (per adult × travellers), ride costs, and to-do / booking costs. */
export function CostsTab() {
  const { trip, setExtras, cur, goToDay } = useTrip();
  const people = trip.extras.travellers ?? 1;
  const money = (n: number) => fmtMoney(Math.round(n * 100) / 100, cur);

  const rows = trip.days.map((d, i) => {
    let must = 0, maybe = 0, estimates = 0, unpriced = 0, rides = 0;
    for (const e of d.entries) {
      if (e.kind === "travel") { rides += e.cost ?? 0; continue; }
      for (const it of e.items) {
        if (!it.text.trim()) continue;
        if (it.cost == null) { if (!NOT_A_PLACE.test(it.text.trim())) unpriced++; continue; }
        if (it.optional) maybe += it.cost; else must += it.cost;
        if (it.costEstimate) estimates++;
      }
    }
    return { i, city: baseCity(d.city), date: dayDate(trip.startDate, i), must, maybe, estimates, unpriced, rides };
  });
  const sum = (k: "must" | "maybe" | "estimates" | "unpriced" | "rides") => rows.reduce((n, r) => n + r[k], 0);
  const entry = sum("must"), maybe = sum("maybe"), rides = sum("rides");
  const todos = trip.extras.todos.filter((t) => t.cost != null && t.text.trim());
  const bookings = todos.reduce((n, t) => n + (t.cost ?? 0), 0);
  const perPerson = entry + rides;
  const group = perPerson * people + bookings;
  const estimates = sum("estimates"), unpriced = sum("unpriced");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <Users className="size-4 text-sage" /><span className="font-semibold">Travellers</span>
          <div className="inline-flex items-center rounded-xl border border-line bg-surface">
            <button onClick={() => setExtras((x) => ({ ...x, travellers: Math.max(1, (x.travellers ?? 1) - 1) }))} disabled={people <= 1} aria-label="One fewer traveller" className="grid size-9 place-items-center text-muted hover:text-ink disabled:opacity-40"><Minus className="size-4" /></button>
            <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">{people}</span>
            <button onClick={() => setExtras((x) => ({ ...x, travellers: Math.min(50, (x.travellers ?? 1) + 1) }))} aria-label="One more traveller" className="grid size-9 place-items-center text-muted hover:text-ink"><Plus className="size-4" /></button>
          </div>
          <span className="text-xs text-muted">Entry prices are per adult.</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Whole trip" icon={<Wallet className="size-4" />} big={money(group)} sub={people > 1 ? `${money(group / people)} each` : undefined} />
        <Card label="Entry prices" icon={<Ticket className="size-4" />} big={money(entry * people)} sub={people > 1 ? `${money(entry)} per person` : "must-dos only"} />
        <Card label="Bookings & to-dos" icon={<Wallet className="size-4" />} big={money(bookings)} sub={`${todos.length} with a cost`} />
        <Card label="If there's time" icon={<CircleHelp className="size-4" />} big={money(maybe * people)} sub="“maybe” places, not in the total" />
      </div>

      {(estimates > 0 || unpriced > 0) && (
        <p className="text-sm text-muted">
          {estimates > 0 && <>{estimates} price{estimates === 1 ? " is an AI estimate" : "s are AI estimates"} (≈), not checked online. </>}
          {unpriced > 0 && <>{unpriced} place{unpriced === 1 ? " has" : "s have"} no price yet, so the total may be low.</>}
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-surface2/70 text-left font-bold text-muted">
            <tr><th className="px-3 py-2.5">Day</th><th className="px-2 py-2.5 text-right">Entry (per person)</th>{rides > 0 && <th className="px-2 py-2.5 text-right">Rides</th>}<th className="px-2 py-2.5 text-right">Maybe</th><th className="px-3 py-2.5">Notes</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.i}>
                <td className="px-3 py-2"><button onClick={() => goToDay(r.i)} className="text-left hover:text-accent">
                  <span className="block font-medium">{fmtDay(r.date, { weekday: "short", day: "numeric", month: "short" }) || `Day ${r.i + 1}`}</span>
                  <span className="block text-xs text-muted">{r.city}</span>
                </button></td>
                <td className="px-2 py-2 text-right tabular-nums">{r.must ? money(r.must) : "—"}</td>
                {rides > 0 && <td className="px-2 py-2 text-right tabular-nums">{r.rides ? money(r.rides) : "—"}</td>}
                <td className="px-2 py-2 text-right tabular-nums text-muted">{r.maybe ? money(r.maybe) : "—"}</td>
                <td className="px-3 py-2 text-xs text-muted">{[r.estimates && `${r.estimates} ≈ estimated`, r.unpriced && `${r.unpriced} not priced`].filter(Boolean).join(" · ")}</td>
              </tr>
            ))}
            {todos.length > 0 && (
              <tr className="bg-surface2/40">
                <td className="px-3 py-2 font-medium">Bookings & to-dos</td>
                <td className="px-2 py-2 text-right tabular-nums" colSpan={rides > 0 ? 3 : 2}>{money(bookings)}</td>
                <td className="px-3 py-2 text-xs text-muted">{todos.map((t) => t.text.trim()).slice(0, 4).join(", ")}{todos.length > 4 ? "…" : ""}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Whole trip = (entry prices{rides > 0 ? " + rides" : ""}) × {people} traveller{people === 1 ? "" : "s"} + bookings & to-dos (counted once). Hotels count if you add them as a to-do with a cost.</p>
    </div>
  );
}

function Card({ label, icon, big, sub }: { label: string; icon: React.ReactNode; big: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">{icon}{label}</div>
      <span className={cn("block truncate font-display text-2xl tabular-nums")}>{big}</span>
      {sub && <span className="mt-0.5 block text-xs text-muted">{sub}</span>}
    </div>
  );
}
