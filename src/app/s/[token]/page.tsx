import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BedDouble, Clock, Navigation, Plane, PlaneTakeoff } from "lucide-react";
import { db } from "@/lib/db";
import { parsePrefs } from "@/lib/prefs";
import {
  type Day, type Flight, type TimeFormat, liftFlights, MODE_LABEL, baseCity, costs, dayDate, fmtDay, fmtDuration, fmtMoney, fmtRange, fmtTime, isLastDay,
  mapsDirections, mapsSearch, parseDays, parseExtras, stays, travelArrive, travelMinutes,
} from "@/lib/itinerary";
import { ModeIcon } from "@/components/mode-icon";
import { RailStrip } from "@/components/rail-strip";
import { DayPlate, RideBar, Station } from "@/components/signs";

export const dynamic = "force-dynamic";

async function load(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  return db.tripPlan.findUnique({ where: { shareToken: token }, include: { user: { select: { name: true, prefs: true } } } });
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const p = await load((await params).token);
  return { title: p ? p.title : "Trip not found", robots: { index: false, follow: false } };
}

/** Read-only page for a trip shared with a link. No login needed; private bits (to-dos, lists, booking links) are left out. */
export default async function SharedTrip({ params }: { params: Promise<{ token: string }> }) {
  const p = await load((await params).token);
  if (!p) notFound();
  const extras = parseExtras(p.extras);
  const start0 = p.startDate ? p.startDate.toISOString().slice(0, 10) : null;
  // trips not opened since flights got their own section: show them the new way anyway
  const lifted = extras.flights ? { days: parseDays(p.days), flights: extras.flights } : liftFlights(parseDays(p.days), start0);
  const days = lifted.days;
  const flights = lifted.flights;
  const prefs = parsePrefs(p.user.prefs);
  const cur = extras.currency || prefs.currency;
  const f = prefs.timeFormat;
  const start = start0;
  const st = stays(days);
  const c = costs(days);
  const moving = days.reduce((n, d) => n + d.entries.reduce((m, e) => m + (e.kind === "travel" ? travelMinutes(e) ?? 0 : 0), 0), 0);

  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-20 pt-6 sm:px-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <p className="flex items-center gap-2 text-sm font-semibold text-muted"><img src="/icons/icon.svg" alt="" className="size-6 rounded-md" />{p.user.name ? `${p.user.name} shared this trip with you` : "A trip shared with you"}</p>
      <h1 className="mt-2 font-display text-3xl sm:text-[40px]">{p.title}</h1>
      <p className="mt-1 text-[14px] sm:text-[15px] text-muted">
        {fmtRange(start, days.length) || "No dates yet"} · {days.length} day{days.length === 1 ? "" : "s"}
        {moving > 0 && <> · {fmtDuration(moving)} on the move</>}
        {c.total > 0 && <> · about {fmtMoney(c.total, cur)} in entry prices per adult</>}
      </p>
      {st.length > 0 && <RailStrip className="-mx-3 mt-3" stations={st.map((s) => ({ city: s.city, nights: s.nights, hotel: s.hotel }))} />}

      <Flights title="Flight there" list={flights.filter((x) => x.leg === "out")} f={f} />
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="hidden border-b-2 border-ink bg-surface text-[13px] font-semibold text-muted md:grid md:grid-cols-[minmax(210px,26%)_1fr]">
          <div className="border-r border-line px-4 py-2.5">The day &amp; where we sleep</div>
          <div className="px-4 py-2.5">The plan</div>
        </div>
        {days.map((d, i) => <DayView key={d.id} d={d} i={i} days={days} start={start} f={f} cur={cur} />)}
      </div>
      <Flights title="Flight home" list={flights.filter((x) => x.leg === "back")} f={f} />
      <p className="mt-4 text-center text-xs text-muted">Prices are for one adult. This page updates when the trip changes.</p>
    </main>
  );
}

function Flights({ title, list, f }: { title: string; list: Flight[]; f: TimeFormat }) {
  if (!list.length) return null;
  const when = (d: string, t: string) => [d ? fmtDay(new Date(`${d}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short" }) : "", t ? fmtTime(t, f) : ""].filter(Boolean).join(", ");
  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex items-center gap-2 border-b border-line bg-surface2/70 px-4 py-2.5 text-sm font-bold text-muted"><Plane className="size-4 text-accent" />{title}</div>
      <ol>
        {list.map((x, k) => (
          <li key={x.id} className={`px-5 py-3 md:px-4 ${k ? "border-t border-dashed border-line" : ""}`}>
            <div className="font-semibold">{[x.from, x.to].filter(Boolean).join(" → ") || "Flight"}</div>
            <div className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-muted">
              {(x.airline || x.number) && <span className="font-semibold text-ink">{[x.airline, x.number].filter(Boolean).join(" ")}</span>}
              {when(x.departDate, x.departTime) && <span>Departs {when(x.departDate, x.departTime)}</span>}
              {when(x.arriveDate, x.arriveTime) && <span>Arrives {when(x.arriveDate, x.arriveTime)}</span>}
            </div>
            {x.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-muted">{x.notes}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function DayView({ d, i, days, start, f, cur }: { d: Day; i: number; days: Day[]; start: string | null; f: TimeFormat; cur: string }) {
  const date = dayDate(start, i);
  const near = baseCity(d.city);
  return (
    <section className="grid border-b border-line last:border-b-0 md:grid-cols-[minmax(210px,26%)_1fr]">
      <div className="space-y-2 border-line bg-surface2/45 px-5 py-5 md:border-r md:px-4 md:py-4">
        <DayPlate n={i + 1} date={date} />
        {d.city && <div className="font-display text-2xl font-bold leading-tight">{d.city}</div>}
        {d.hotel
          ? <div className="flex items-start gap-1.5 text-sm"><BedDouble className="mt-0.5 size-4 shrink-0 text-muted" />{d.hotel}</div>
          : isLastDay(days, i) ? <div className="flex items-center gap-1.5 text-sm text-muted"><PlaneTakeoff className="size-4" />Last day, heading home</div> : null}
        {d.notes && <p className="whitespace-pre-line text-xs italic text-muted">{d.notes}</p>}
      </div>
      <div className="min-w-0 px-5 py-4 md:px-4 md:py-3">
        {d.entries.length === 0 && <p className="text-sm text-muted">Nothing planned yet.</p>}
        {/* the day as a rail line: stops are stations, rides the green stretches */}
        <ol className={`relative space-y-3 md:space-y-2 ${d.entries.length > 1 ? "before:absolute before:inset-y-3 before:left-[calc(4.5rem+0.5rem+6.5px)] before:w-[3px] before:rounded-full before:bg-rail" : ""}`}>
          {d.entries.map((e) => e.kind === "activity" ? (
            <li key={e.id} className="grid grid-cols-[4.5rem_16px_1fr] gap-2">
              <div className="font-display text-[15px] font-bold">{fmtTime(e.time, f)}{e.endTime && <span className="block text-[13px] font-medium text-muted">to {fmtTime(e.endTime, f)}</span>}</div>
              <Station dim={!e.time} className="mt-[3px]" />
              <div className="min-w-0">
                {e.title && <div className="font-bold">{e.title}</div>}
                {e.notes && <p className="whitespace-pre-line text-xs text-muted">{e.notes}</p>}
                {e.items.some((it) => it.text.trim()) && (
                  <ul className="mt-0.5 space-y-0.5">
                    {e.items.filter((it) => it.text.trim()).map((it) => (
                      <li key={it.id} className="flex items-start gap-2 text-[14px] sm:text-[15px]">
                        <span className={`mt-[9px] size-1.5 shrink-0 rounded-full ${it.optional ? "border border-muted" : "bg-accent/70"}`} aria-hidden />
                        <span className={it.optional ? "italic text-muted" : ""}>
                          <a href={mapsSearch(it.text, near)} target="_blank" rel="noreferrer" className="hover:text-accent hover:underline">{it.text}</a>
                          {it.optional && <span className="text-xs font-semibold"> (if there's time)</span>}
                          {it.cost != null && <span className="text-[12px] sm:text-[13px] text-muted"> · {fmtMoney(it.cost, cur)}</span>}
                          {it.note && <span className="block text-xs text-muted">{it.note}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ) : (
            <li key={e.id} className="grid grid-cols-[4.5rem_16px_1fr] gap-2 text-sm">
              <div className="pt-1.5 font-display text-[15px] font-bold text-sage">{fmtTime(e.time, f)}</div>
              <RideBar />
              <div className="min-w-0 rounded-lg bg-sage/[0.08] px-3 py-1.5 ring-1 ring-sage/15">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 font-bold text-sage"><ModeIcon mode={e.mode} />{MODE_LABEL[e.mode]}</span>
                  <span>{[e.from, e.to].filter(Boolean).join(" → ")}</span>
                  {travelMinutes(e) != null && <span className="inline-flex items-center gap-0.5 text-muted"><Clock className="size-3.5" />{fmtDuration(travelMinutes(e))}</span>}
                  {travelArrive(e) && <span className="text-muted">arrive {fmtTime(travelArrive(e), f)}</span>}
                </div>
                {e.service && <div className="text-xs font-semibold text-muted">{e.service}</div>}
                {e.notes && <p className="whitespace-pre-line text-xs text-muted">{e.notes}</p>}
                {(() => { const gm = mapsDirections(e.from, e.to, e.mode); return gm && <a href={gm} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-sage hover:underline"><Navigation className="size-3" />Route on Google Maps</a>; })()}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
