"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BedDouble, CalendarClock, CircleAlert, ClipboardPaste, Plus } from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Day, type Extras, daysBetween, fmtDay, fmtDuration, fmtMoney, fmtRange, fmtTime, stays, todayLocal, travelArrive, toMin,
} from "@/lib/itinerary";
import { usePrefs } from "@/components/prefs";
import { ModeIcon } from "@/components/mode-icon";
import { RailStrip } from "@/components/rail-strip";
import { DayPlate, RideBar, Station } from "@/components/signs";
import { sortTrips } from "@/components/shell/app-shell";
import { CalendarTile, TripCard, countdown, tripPhase, type TripLite } from "@/components/trips/trip-card";

type Trip = TripLite & { days: Day[]; extras: Extras };

const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export function HomeView({ name, trips }: { name: string; trips: Trip[] }) {
  const [today, setToday] = useState<string | null>(null);
  const [hello, setHello] = useState("Hello");
  useEffect(() => { setToday(todayLocal()); setHello(greeting()); }, []);

  const sorted = useMemo(() => (today ? sortTrips(trips, today) : trips), [trips, today]);
  const featured = sorted.find((t) => { const k = tripPhase(t, today).kind; return k === "now" || k === "soon"; });
  const { attention, later } = useMemo(() => {
    const l = { n: 0 };
    return { attention: buildAttention(sorted.filter((t) => tripPhase(t, today).kind !== "past"), today, l), later: l.n };
  }, [sorted, today]);
  const first = name.split(/\s+/)[0];

  if (trips.length === 0) return <Welcome name={first} />;

  return (
    <div className="page-enter mx-auto max-w-6xl space-y-10 px-5 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted">{today ? fmtDay(new Date(`${today}T00:00:00Z`), { weekday: "long", day: "numeric", month: "long" }) : " "}</p>
          <h1 className="mt-1 text-4xl">{hello}, {first}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/trips?import=1" className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-surface2"><ClipboardPaste className="size-4" />Bring in a Google Doc</Link>
          <Link href="/trips?new=1" className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accentink shadow-card hover:brightness-110"><Plus className="size-4" />Plan a new trip</Link>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        {featured ? <Featured t={featured} today={today} /> : (
          <div className="rounded-3xl border border-line bg-surface p-8 shadow-card">
            <h2 className="text-2xl">Nothing coming up</h2>
            <p className="mt-2 text-muted">Start planning the next one, or give one of your trips some dates.</p>
            <Link href="/trips?new=1" className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accentink"><Plus className="size-4" />Plan a new trip</Link>
          </div>
        )}

        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card" aria-labelledby="todo-h">
          <h2 id="todo-h" className="text-xl">Things to sort out</h2>
          {attention.length === 0 ? (
            <p className="mt-2 text-sm text-muted">You're all caught up. To-dos show up here a month before they're due.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {attention.slice(0, 7).map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="-mx-2 flex items-start gap-3 rounded-xl px-2 py-2.5 hover:bg-surface2">
                    <span className={cn("mt-0.5 shrink-0", a.tone === "bad" ? "text-bad" : a.tone === "warn" ? "text-warn" : "text-muted")}>{a.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold leading-snug">{a.title}</span>
                      <span className={cn("block truncate text-xs", a.tone === "bad" ? "font-semibold text-bad" : a.tone === "warn" ? "font-semibold text-warn" : "text-muted")}>{a.sub}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {(attention.length > 7 || later > 0) && (
            <p className="mt-2 text-xs text-muted">
              {[attention.length > 7 && `${attention.length - 7} more`, later > 0 && `${later} to-do${later === 1 ? "" : "s"} due later`].filter(Boolean).join(" · ")}
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="trips-h">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 id="trips-h" className="text-2xl">Your trips</h2>
          <Link href="/trips" className="inline-flex items-center gap-1 text-sm font-bold text-accent hover:underline">See all<ArrowRight className="size-4" /></Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
          {sorted.slice(0, 6).map((t) => <TripCard key={t.id} t={t} today={today} />)}
        </div>
      </section>
    </div>
  );
}

function Featured({ t, today }: { t: Trip; today: string | null }) {
  const { prefs } = usePrefs();
  const ph = tripPhase(t, today);
  const st = stays(t.days);
  const cur = t.extras.currency || prefs.currency;

  if (ph.kind === "now") {
    const i = ph.dayIndex ?? 0;
    const d = t.days[i];
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const nextIdx = d?.entries.findIndex((e) => (toMin(e.time) ?? -1) >= nowMin) ?? -1;
    return (
      <section className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <p className="text-sm font-bold text-good">{ph.label}</p>
        <h2 className="mt-1 text-3xl">{d?.city || t.title}</h2>
        {d?.hotel && <p className="mt-2 flex items-center gap-1.5 text-sm text-muted"><BedDouble className="size-4" />Tonight: {d.hotel}</p>}
        <p className="mb-2 mt-6 font-bold">Today's plan</p>
        {!d || d.entries.length === 0 ? <p className="text-sm text-muted">Nothing planned today. Enjoy the slow day.</p> : (
          <ol className="space-y-1">
            {d.entries.map((e, k) => (
              <li key={e.id} className={cn("flex gap-3 rounded-xl px-3 py-2", k === nextIdx && "bg-accent/10", (k < nextIdx || (nextIdx === -1 && toMin(e.time) != null)) && "opacity-55")}>
                <span className="w-16 shrink-0 text-sm font-semibold tabular-nums text-muted">{fmtTime(e.time, prefs.timeFormat)}</span>
                <span className="min-w-0 text-sm">
                  {e.kind === "travel"
                    ? <span className="inline-flex items-center gap-1.5 text-sage"><ModeIcon mode={e.mode} />{[e.from, e.to].filter(Boolean).join(" → ")}{travelArrive(e) ? `, arrive ${fmtTime(travelArrive(e), prefs.timeFormat)}` : ""}</span>
                    : <><span className="font-semibold">{e.title || e.items[0]?.text}</span>{e.items.length > 0 && <span className="block truncate text-xs text-muted">{e.items.map((x) => x.text).join(" · ")}</span>}</>}
                </span>
              </li>
            ))}
          </ol>
        )}
        <Link href={`/trips/${t.id}#day-${i + 1}`} className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accentink hover:brightness-110">Open today<ArrowRight className="size-4" /></Link>
      </section>
    );
  }

  return (
    <section className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-8">
      <div className="flex items-start gap-5">
        <CalendarTile date={t.startDate} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-accent">Your next trip{ph.kind === "soon" ? ` · ${ph.days === 1 ? "tomorrow!" : ph.days <= 60 ? `${ph.days} days to go` : countdown(ph.days).replace(/^In /, "") + " to go"}` : ""}</p>
          <h2 className="mt-1 text-3xl sm:text-4xl">{t.title}</h2>
          <p className="mt-1 text-muted">{fmtRange(t.startDate, t.dayCount)} · {t.dayCount} days</p>
        </div>
      </div>

      {st.length > 0 && (
        <div className="mt-6">
          <p className="text-sm font-bold text-muted">Where you'll stay</p>
          <RailStrip className="-mx-3 mt-2" stations={st.map((s) => ({ city: s.city, nights: s.nights, hotel: s.hotel }))} />
        </div>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 sm:grid-cols-4">
        <Stat label="Places to see" value={String(t.spots)} />
        <Stat label="Rides" value={t.legs ? String(t.legs) : "None yet"} />
        <Stat label="Time on the move" value={t.travelMinutes ? fmtDuration(t.travelMinutes) : "Not set"} />
        <Stat label="Entry prices" value={t.cost ? fmtMoney(t.cost, cur) : "Not set"} />
      </dl>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href={`/trips/${t.id}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accentink hover:brightness-110">Open the plan<ArrowRight className="size-4" /></Link>
      </div>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-display text-xl", tone === "warn" && "text-warn")}>{value}</dd>
    </div>
  );
}

type Attention = { key: string; title: string; sub: string; href: string; tone: "bad" | "warn" | "muted"; icon: React.ReactNode; sort: number };

const LATER_DAYS = 30;

function buildAttention(trips: Trip[], today: string | null, later = { n: 0 }): Attention[] {
  if (!today) return [];
  const out: Attention[] = [];
  const due = (d: string) => daysBetween(today, d);
  const when = (n: number) => (n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : n > 60 ? `Due in ${Math.round(n / 30)} months` : `Due in ${n} days`);
  for (const t of trips) {
    // to-dos without a date only matter once the trip is getting close (or has no dates yet to tell)
    const startsIn = t.startDate ? due(t.startDate) : null;
    const soonish = startsIn == null || startsIn <= 45;
    for (const td of t.extras.todos) {
      if (td.done || !td.text.trim()) continue;
      const n = td.due ? due(td.due) : null;
      if (n == null && !soonish) continue;
      // something due months from now isn't a thing to sort out yet: it shows up a month before
      if (n != null && n > LATER_DAYS) { later.n += 1; continue; }
      out.push({ key: `${t.id}-${td.id}`, title: td.text, sub: `${t.title}${n != null ? ` · ${when(n)}` : ""}`, href: `/trips/${t.id}?tab=todo`,
        tone: n != null && n < 0 ? "bad" : n != null && n <= 7 ? "warn" : "muted", icon: <CalendarClock className="size-4" />, sort: n ?? 9999 });
    }
    for (const c of t.closed ?? []) {
      out.push({ key: `${t.id}-closed-${c.day}-${c.place}`, title: `${c.place} is ${c.why[0].toLowerCase()}${c.why.slice(1)} that day`, sub: `${t.title} · planned for ${fmtDay(new Date(Date.parse(`${t.startDate}T00:00:00Z`) + c.day * 86_400_000), { weekday: "short", day: "numeric", month: "short" })}`,
        href: `/trips/${t.id}#day-${c.day + 1}`, tone: "bad", icon: <CircleAlert className="size-4" />, sort: -900 });
    }
    if (t.clashes > 0) out.push({ key: `${t.id}-clash`, title: `${t.clashes} timing clash${t.clashes > 1 ? "es" : ""} in your plan`, sub: `${t.title}${t.firstClashDay >= 0 ? ` · first on day ${t.firstClashDay + 1}` : ""}`, href: `/trips/${t.id}${t.firstClashDay >= 0 ? `#day-${t.firstClashDay + 1}` : ""}`, tone: "bad", icon: <CircleAlert className="size-4" />, sort: -1000 });
  }
  return out.sort((a, b) => a.sort - b.sort);
}

function Welcome({ name }: { name: string }) {
  return (
    <div className="page-enter mx-auto max-w-3xl px-6 py-14 sm:py-20">
      <h1 className="text-4xl sm:text-5xl">Hi {name}, where to next?</h1>
      <p className="mt-4 max-w-xl text-lg text-muted">Plan each day the way you already do in Google Docs: where you sleep on the left, what you're doing hour by hour on the right. Routiq adds up the travel times for you.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/trips?new=1" className="inline-flex h-12 items-center gap-2 rounded-xl bg-accent px-5 font-bold text-accentink shadow-card hover:brightness-110"><Plus className="size-5" />Plan a new trip</Link>
        <Link href="/trips?import=1" className="inline-flex h-12 items-center gap-2 rounded-xl border border-line bg-surface px-5 font-semibold hover:bg-surface2"><ClipboardPaste className="size-5" />Bring in a Google Doc</Link>
      </div>
      <figure className="mt-12 overflow-hidden rounded-2xl border border-line bg-surface text-left text-sm shadow-card">
        <div className="grid grid-cols-[36%_1fr]">
          <div className="space-y-2 border-r border-line bg-surface2/45 p-4">
            <DayPlate n={3} date={new Date(Date.UTC(2026, 11, 26))} compact />
            <div className="font-display text-xl font-bold leading-tight">Nagoya ⇄ Inuyama</div>
            <div className="flex items-center gap-1 text-xs text-muted"><BedDouble className="size-3.5" />Hotel near Nagoya Stn</div>
          </div>
          {/* the same rail line as the real plan: stops are stations, the ride is the green stretch */}
          <ol className="relative space-y-2 p-4 before:absolute before:inset-y-6 before:left-[calc(1rem+4rem+0.5rem+6.5px)] before:w-[3px] before:rounded-full before:bg-rail">
            <li className="grid grid-cols-[4rem_16px_1fr] gap-2">
              <b className="font-display text-[15px]">8:00am</b><Station className="mt-[3px]" />
              <div><div className="font-bold">Nagoya</div><ul className="text-muted"><li>· Atsuta Jingu</li><li>· Nagoya Castle <span className="text-xs">¥1,000</span></li></ul></div>
            </li>
            <li className="grid grid-cols-[4rem_16px_1fr] gap-2">
              <b className="pt-1 font-display text-[15px] text-sage">12:00pm</b><RideBar />
              <div className="flex flex-wrap items-center gap-x-2 rounded-lg bg-sage/[0.08] px-2.5 py-1 text-sage ring-1 ring-sage/15"><ModeIcon mode="train" /><span className="text-ink">Nagoya → Inuyama</span><span className="text-muted">30 min · arrive 12:30pm</span></div>
            </li>
            <li className="grid grid-cols-[4rem_16px_1fr] gap-2">
              <b className="font-display text-[15px]">12:30pm</b><Station className="mt-[3px]" />
              <div className="font-bold">Inuyama</div>
            </li>
          </ol>
        </div>
        <figcaption className="border-t border-line p-3 text-center text-xs text-muted">Copy it back into Google Docs any time. It pastes as the same table.</figcaption>
      </figure>
    </div>
  );
}
