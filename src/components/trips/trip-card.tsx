"use client";
import Link from "next/link";
import { CalendarDays, Clock, MapPin, Ticket, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/client/api";
import { daysBetween, fmtDuration, fmtMoney, fmtRange } from "@/lib/itinerary";
import type { TripSummary } from "@/server/trips";

export type TripLite = Omit<TripSummary, never>;

export function tripPhase(t: { startDate: string | null; dayCount: number }, today: string | null) {
  if (!t.startDate || !today) return { kind: "undated" as const, label: "No dates yet" };
  const from = daysBetween(today, t.startDate);
  const to = from + t.dayCount - 1;
  if (from <= 0 && to >= 0) return { kind: "now" as const, label: `Day ${1 - from} of ${t.dayCount}`, dayIndex: -from };
  if (to < 0) return { kind: "past" as const, label: "Done" };
  return { kind: "soon" as const, label: from === 1 ? "Tomorrow" : `In ${from} days`, days: from };
}

/** A soft colour per trip, derived from its id (no images needed). */
export function tripHue(id: string) {
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function TripCover({ id, title, className, children }: { id: string; title: string; className?: string; children?: React.ReactNode }) {
  const h = tripHue(id);
  return (
    <div className={cn("relative overflow-hidden", className)}
      style={{ background: `linear-gradient(135deg, hsl(${h} 70% 55%), hsl(${(h + 40) % 360} 75% 45%))` }}>
      <svg className="absolute inset-0 size-full opacity-25" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden>
        <path d="M0 120 C 60 90, 110 140, 170 105 S 280 60, 330 95 S 390 120, 400 100" fill="none" stroke="white" strokeWidth="2" strokeDasharray="6 7" />
        <circle cx="170" cy="105" r="5" fill="white" /><circle cx="330" cy="95" r="5" fill="white" />
      </svg>
      <span className="absolute -bottom-6 right-3 select-none text-[88px] font-black leading-none text-white/15" aria-hidden>{title.trim().slice(0, 1).toUpperCase()}</span>
      {children}
    </div>
  );
}

export function TripCard({ t, today, onDelete, onDuplicate }: { t: TripLite; today: string | null; onDelete?: () => void; onDuplicate?: () => void }) {
  const ph = tripPhase(t, today);
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition hover:-translate-y-0.5 hover:shadow-lg">
      <Link href={`/trips/${t.id}`} className="block">
        <TripCover id={t.id} title={t.title} className="h-24">
          <span className={cn("absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur",
            ph.kind === "now" ? "bg-white text-good" : "bg-black/25 text-white")}>{ph.label}</span>
        </TripCover>
        <div className="space-y-2 p-4">
          <h3 className="truncate text-[17px]">{t.title}</h3>
          <p className="flex items-center gap-1.5 text-sm text-muted"><CalendarDays className="size-4 shrink-0" />{fmtRange(t.startDate, t.dayCount) || "Add dates"} · {t.dayCount} day{t.dayCount === 1 ? "" : "s"}</p>
          {t.cities.length > 0 && <p className="flex items-center gap-1.5 text-sm text-muted"><MapPin className="size-4 shrink-0" /><span className="truncate">{t.cities.join(" → ")}</span></p>}
          <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
            {t.legs > 0 && <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", t.legsBooked === t.legs ? "bg-good/12 text-good" : "bg-surface2 text-muted")}><Ticket className="size-3" />{t.legsBooked}/{t.legs} booked</span>}
            {t.travelMinutes > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-surface2 px-2 py-0.5 text-muted"><Clock className="size-3" />{fmtDuration(t.travelMinutes)} travel</span>}
            {t.cost > 0 && <span className="rounded-full bg-surface2 px-2 py-0.5 text-muted">{fmtMoney(t.cost, t.currency)}</span>}
            {t.clashes > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-bad/10 px-2 py-0.5 text-bad"><TriangleAlert className="size-3" />{t.clashes} clash{t.clashes > 1 ? "es" : ""}</span>}
          </div>
        </div>
      </Link>
      {(onDelete || onDuplicate) && (
        <div className="absolute right-2 top-2 flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          {onDuplicate && <button onClick={onDuplicate} className="rounded-lg bg-black/30 px-2 py-1 text-xs font-medium text-white backdrop-blur hover:bg-black/45">Duplicate</button>}
          {onDelete && <button onClick={onDelete} className="rounded-lg bg-black/30 px-2 py-1 text-xs font-medium text-white backdrop-blur hover:bg-bad">Delete</button>}
        </div>
      )}
    </div>
  );
}
