"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BedDouble, CalendarClock, CircleAlert, ClipboardPaste, ListChecks, MapPin, Plus, Sparkles, Ticket } from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Day, type Extras, MODE_ICON, dayDate, daysBetween, fmtDay, fmtDuration, fmtMoney, fmtRange, fmtTime, stays, todayLocal, travelArrive, toMin,
} from "@/lib/itinerary";
import { usePrefs } from "@/components/prefs";
import { sortTrips } from "@/components/shell/app-shell";
import { TripCard, TripCover, tripPhase, type TripLite } from "@/components/trips/trip-card";

type Trip = TripLite & { days: Day[]; extras: Extras };

const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export function HomeView({ name, trips }: { name: string; trips: Trip[] }) {
  const [today, setToday] = useState<string | null>(null);
  const [hello, setHello] = useState("Hello");
  useEffect(() => { setToday(todayLocal()); setHello(greeting()); }, []);

  const sorted = useMemo(() => (today ? sortTrips(trips, today) : trips), [trips, today]);
  const featured = sorted.find((t) => { const k = tripPhase(t, today).kind; return k === "now" || k === "soon"; });
  const attention = useMemo(() => buildAttention(sorted.filter((t) => tripPhase(t, today).kind !== "past"), today), [sorted, today]);
  const first = name.split(/\s+/)[0];

  if (trips.length === 0) return <Welcome name={first} />;

  return (
    <div className="page-enter mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{today ? fmtDay(new Date(`${today}T00:00:00Z`), { weekday: "long", day: "numeric", month: "long" }) : " "}</p>
          <h1 className="mt-1 text-3xl sm:text-4xl">{hello}, {first}</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/trips?import=1" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><ClipboardPaste className="size-4" />Import from Google Docs</Link>
          <Link href="/trips?new=1" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accentink shadow-sm hover:brightness-110"><Plus className="size-4" />New trip</Link>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        {featured ? <Featured t={featured} today={today} /> : (
          <div className="flex flex-col items-start justify-center gap-3 rounded-3xl border border-dashed border-line bg-surface p-8">
            <Sparkles className="size-6 text-accent" />
            <h2 className="text-xl">No upcoming trips</h2>
            <p className="text-sm text-muted">Plan the next one — or give an existing trip some dates.</p>
            <Link href="/trips?new=1" className="mt-2 inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accentink"><Plus className="size-4" />New trip</Link>
          </div>
        )}

        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card" aria-labelledby="todo-h">
          <h2 id="todo-h" className="flex items-center gap-2 text-base"><ListChecks className="size-5 text-accent" />Before you go</h2>
          {attention.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Nothing waiting. Bookings and to-dos with dates will show up here.</p>
          ) : (
            <ul className="mt-3 space-y-1">
              {attention.slice(0, 8).map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex items-start gap-3 rounded-xl px-2 py-2 hover:bg-surface2">
                    <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg text-sm", a.tone === "bad" ? "bg-bad/10 text-bad" : a.tone === "warn" ? "bg-warn/12 text-warn" : "bg-surface2 text-muted")}>
                      {a.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.title}</span>
                      <span className={cn("block truncate text-xs", a.tone === "bad" ? "text-bad" : a.tone === "warn" ? "text-warn" : "text-muted")}>{a.sub}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {attention.length > 8 && <p className="mt-2 px-2 text-xs text-muted">+{attention.length - 8} more</p>}
        </section>
      </div>

      <section aria-labelledby="trips-h">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="trips-h" className="text-xl">Your trips</h2>
          <Link href="/trips" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">All trips<ArrowRight className="size-4" /></Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
      <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
        <TripCover id={t.id} title={t.title} className="p-6 text-white">
          <p className="relative text-sm font-medium text-white/85">Happening now · {ph.label}</p>
          <h2 className="relative mt-1 text-3xl text-white">{d?.city || t.title}</h2>
          {d?.hotel && <p className="relative mt-2 flex items-center gap-1.5 text-sm text-white/90"><BedDouble className="size-4" />{d.hotel}</p>}
        </TripCover>
        <div className="p-5">
          <h3 className="mb-2 text-sm font-semibold text-muted">Today</h3>
          {!d || d.entries.length === 0 ? <p className="text-sm text-muted">Nothing planned today.</p> : (
            <ol className="space-y-1">
              {d.entries.map((e, k) => (
                <li key={e.id} className={cn("flex gap-3 rounded-xl px-3 py-2", k === nextIdx ? "bg-accent/10" : "", k < nextIdx || (nextIdx === -1 && toMin(e.time) != null) ? "opacity-55" : "")}>
                  <span className="w-16 shrink-0 text-sm tabular-nums text-muted">{fmtTime(e.time, prefs.timeFormat)}</span>
                  <span className="min-w-0 text-sm">
                    {e.kind === "travel"
                      ? <span className="text-muted">{MODE_ICON[e.mode]} {[e.from, e.to].filter(Boolean).join(" → ")}{travelArrive(e) ? ` · arrive ${fmtTime(travelArrive(e), prefs.timeFormat)}` : ""}</span>
                      : <><span className="font-medium">{e.title || e.items[0]?.text}</span>{e.items.length > 0 && <span className="block truncate text-xs text-muted">{e.items.map((x) => x.text).join(" · ")}</span>}</>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <Link href={`/trips/${t.id}#day-${i + 1}`} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-medium text-bg hover:opacity-90">Open itinerary<ArrowRight className="size-4" /></Link>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
      <TripCover id={t.id} title={t.title} className="p-6 text-white sm:p-8">
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white/85">Next trip</p>
            <h2 className="mt-1 truncate text-3xl text-white sm:text-4xl">{t.title}</h2>
            <p className="mt-2 text-sm text-white/90">{fmtRange(t.startDate, t.dayCount)} · {t.dayCount} days</p>
          </div>
          {ph.kind === "soon" && (
            <div className="rounded-2xl bg-white/15 px-4 py-3 text-center backdrop-blur">
              <div className="text-4xl font-bold leading-none tabular-nums">{ph.days}</div>
              <div className="mt-1 text-xs font-medium uppercase tracking-wide text-white/85">day{ph.days === 1 ? "" : "s"} to go</div>
            </div>
          )}
        </div>
      </TripCover>
      <div className="space-y-5 p-5 sm:p-6">
        {st.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {st.map((s, k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                {k > 0 && <ArrowRight className="size-3.5 text-muted" />}
                <span className="inline-flex items-center gap-1 rounded-full bg-surface2 px-2.5 py-1 text-xs font-medium"><MapPin className="size-3 text-accent" />{s.city || "—"}<span className="text-muted">· {s.nights}n</span></span>
              </span>
            ))}
          </div>
        )}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Spots" value={String(t.spots)} />
          <Stat label="Transport" value={t.legs ? `${t.legsBooked}/${t.legs} booked` : "—"} tone={t.legs && t.legsBooked < t.legs ? "warn" : undefined} />
          <Stat label="Time travelling" value={t.travelMinutes ? fmtDuration(t.travelMinutes) : "—"} />
          <Stat label="Planned cost" value={t.cost ? fmtMoney(t.cost, cur) : "—"} />
        </dl>
        <div className="flex flex-wrap gap-2">
          <Link href={`/trips/${t.id}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-medium text-bg hover:opacity-90">Open itinerary<ArrowRight className="size-4" /></Link>
          <Link href={`/trips/${t.id}?tab=transport`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm font-medium hover:bg-surface2"><Ticket className="size-4" />Transport</Link>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="rounded-2xl bg-surface2/70 px-3.5 py-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cn("mt-0.5 truncate text-[15px] font-semibold", tone === "warn" && "text-warn")}>{value}</dd>
    </div>
  );
}

type Attention = { key: string; title: string; sub: string; href: string; tone: "bad" | "warn" | "muted"; icon: React.ReactNode; sort: number };

function buildAttention(trips: Trip[], today: string | null): Attention[] {
  if (!today) return [];
  const out: Attention[] = [];
  const due = (d: string) => daysBetween(today, d);
  const when = (n: number) => (n < 0 ? `${-n} day${n === -1 ? "" : "s"} overdue` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due in ${n} days`);
  for (const t of trips) {
    for (const td of t.extras.todos) {
      if (td.done || !td.text.trim()) continue;
      const n = td.due ? due(td.due) : null;
      out.push({ key: `${t.id}-${td.id}`, title: td.text, sub: `${t.title}${n != null ? ` · ${when(n)}` : ""}`, href: `/trips/${t.id}?tab=todo`,
        tone: n != null && n < 0 ? "bad" : n != null && n <= 7 ? "warn" : "muted", icon: <CalendarClock className="size-4" />, sort: n ?? 9999 });
    }
    t.days.forEach((d, i) => d.entries.forEach((e) => {
      if (e.kind !== "travel" || e.booked || (!e.bookBy && e.mode !== "flight" && e.mode !== "bus" && e.mode !== "shinkansen")) return;
      const n = e.bookBy ? due(e.bookBy) : null;
      const date = fmtDay(dayDate(t.startDate, i));
      out.push({ key: `${t.id}-${e.id}`, title: `Book ${MODE_ICON[e.mode]} ${[e.from, e.to].filter(Boolean).join(" → ") || "transport"}`,
        sub: `${t.title}${date ? ` · ${date}` : ""}${n != null ? ` · ${when(n)}` : ""}`, href: `/trips/${t.id}?tab=transport`,
        tone: n != null && n < 0 ? "bad" : n != null && n <= 7 ? "warn" : "muted", icon: <Ticket className="size-4" />, sort: n ?? 5000 + i });
    }));
    if (t.clashes > 0) out.push({ key: `${t.id}-clash`, title: `${t.clashes} timing clash${t.clashes > 1 ? "es" : ""}`, sub: t.title, href: `/trips/${t.id}`, tone: "bad", icon: <CircleAlert className="size-4" />, sort: -1000 });
  }
  return out.sort((a, b) => a.sort - b.sort);
}

function Welcome({ name }: { name: string }) {
  return (
    <div className="page-enter mx-auto flex max-w-3xl flex-col items-center px-6 py-16 text-center sm:py-24">
      <span className="grid size-14 place-items-center rounded-2xl bg-accent/12 text-accent"><Sparkles className="size-7" /></span>
      <h1 className="mt-6 text-4xl">Welcome, {name}</h1>
      <p className="mt-3 max-w-xl text-muted">Plan trips the way you already do in Google Docs — one row per day, where you sleep on the left, the plan hour by hour on the right — with travel times worked out for you.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/trips?new=1" className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-medium text-accentink shadow-sm hover:brightness-110"><Plus className="size-4" />Start a new trip</Link>
        <Link href="/trips?import=1" className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-5 text-sm font-medium hover:bg-surface2"><ClipboardPaste className="size-4" />Import a Google Doc</Link>
      </div>
      <div className="mt-12 w-full overflow-hidden rounded-2xl border border-line bg-surface text-left text-sm shadow-card">
        <div className="grid grid-cols-[34%_1fr] border-b border-line">
          <div className="border-r border-line p-4"><div className="font-semibold">26 Dec Sat</div><div className="mt-1">Nagoya ⇄ Inuyama</div><div className="mt-1 text-xs text-muted">🏨 Hotel near Nagoya Stn</div></div>
          <div className="space-y-1.5 p-4">
            <div><b className="tabular-nums">8:00am</b> Nagoya</div>
            <ul className="ml-5 list-disc text-muted"><li>Atsuta Jingu</li><li>Nagoya Castle (¥1,000)</li></ul>
            <div className="rounded-lg bg-surface2 px-2 py-1 text-muted">12:00pm 🚆 Nagoya → Inuyama · 30 min · arrive 12:30pm</div>
            <div><b className="tabular-nums">12:30pm</b> Inuyama</div>
          </div>
        </div>
        <p className="p-3 text-center text-xs text-muted">Copy it back to Google Docs any time — it pastes as the same 2-column table.</p>
      </div>
    </div>
  );
}
