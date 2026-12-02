"use client";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { cn } from "@/lib/client/api";
import { daysBetween, fmtDuration, fmtMoney, fmtRange } from "@/lib/itinerary";
import type { TripSummary } from "@/server/trips";

export type TripLite = Omit<TripSummary, never>;

/** "In 12 days", or "In 13 months" once it's far enough off that counting days stops meaning much. */
export function countdown(days: number) {
  if (days === 1) return "Tomorrow!";
  if (days <= 60) return `In ${days} days`;
  const m = Math.round(days / 30.44);
  return m >= 24 ? `In ${Math.round(days / 365.25)} years` : `In ${m} months`;
}

export function tripPhase(t: { startDate: string | null; dayCount: number }, today: string | null) {
  if (!t.startDate || !today) return { kind: "undated" as const, label: "No dates yet" };
  const from = daysBetween(today, t.startDate);
  const to = from + t.dayCount - 1;
  if (from <= 0 && to >= 0) return { kind: "now" as const, label: `You're on day ${1 - from} of ${t.dayCount}`, dayIndex: -from };
  if (to < 0) return { kind: "past" as const, label: "Been there" };
  return { kind: "soon" as const, label: countdown(from), days: from };
}

/** A little tear-off calendar page showing when the trip starts. Clear at a glance, no decoration needed. */
export function CalendarTile({ date, className, size = "md" }: { date: string | null; className?: string; size?: "md" | "lg" }) {
  const d = date ? new Date(`${date}T00:00:00Z`) : null;
  const month = d ? d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) : "Date";
  const day = d ? d.getUTCDate() : "?";
  return (
    <div className={cn("shrink-0 self-start overflow-hidden rounded-xl border border-line bg-surface text-center shadow-card", size === "lg" ? "w-20" : "w-14", className)} aria-hidden>
      <div className={cn("bg-accent font-bold uppercase text-accentink", size === "lg" ? "py-1 text-xs tracking-wide" : "py-0.5 text-[10px] tracking-wide")}>{month}</div>
      <div className={cn("font-display leading-none", size === "lg" ? "py-2.5 text-4xl" : "py-1.5 text-2xl", !d && "text-muted")}>{day}</div>
    </div>
  );
}

export function TripCard({ t, today, onDelete, onDuplicate }: { t: TripLite; today: string | null; onDelete?: () => void; onDuplicate?: () => void }) {
  const ph = tripPhase(t, today);
  const facts = [
    t.travelMinutes > 0 ? `${fmtDuration(t.travelMinutes)} on the move` : "",
    t.cost > 0 ? `${fmtMoney(t.cost, t.currency)} entry prices` : "",
  ].filter(Boolean);
  return (
    <div className="group relative rounded-2xl border border-line bg-surface shadow-card transition-colors hover:border-accent/50">
      <Link href={`/trips/${t.id}`} className="flex gap-4 p-4">
        <CalendarTile date={t.startDate} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs font-semibold", ph.kind === "now" ? "text-good" : ph.kind === "soon" ? "text-accent" : "text-muted")}>{ph.label}</p>
          <h3 className="mt-0.5 truncate text-lg">{t.title}</h3>
          <p className="mt-0.5 text-sm text-muted">{fmtRange(t.startDate, t.dayCount) || "Add your dates"} · {t.dayCount} day{t.dayCount === 1 ? "" : "s"}</p>
          {t.cities.length > 0 && <p className="mt-2 flex items-center gap-1.5 text-sm"><MapPin className="size-3.5 shrink-0 text-sage" /><span className="truncate">{t.cities.join(" → ")}</span></p>}
          {facts.length > 0 && <p className="mt-1 truncate text-xs text-muted">{facts.join(" · ")}</p>}
          {t.clashes > 0 && <p className="mt-1 text-xs font-semibold text-bad">{t.clashes} timing clash{t.clashes > 1 ? "es" : ""} to fix</p>}
        </div>
      </Link>
      {(onDelete || onDuplicate) && (
        <div className="absolute bottom-3 right-3 flex gap-1 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          {onDuplicate && <button onClick={onDuplicate} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface2 hover:text-ink">Copy</button>}
          {onDelete && <button onClick={onDelete} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-bad/10 hover:text-bad">Delete</button>}
        </div>
      )}
    </div>
  );
}
