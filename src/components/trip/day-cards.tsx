"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { BedDouble, Expand, ExternalLink, Loader2, MapPin as MapPinIcon, Pencil, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/client/api";
import {
  type Day, MODE_LABEL, travelArrive, baseCity, closedOn, dayDate, fmtDay, fmtDuration, fmtMoney, fmtTime, mapsDayRoute, mapsSearch, travelMinutes,
} from "@/lib/itinerary";
import { useTrip } from "./context";
import { ModeIcon } from "@/components/mode-icon";
import { dayCities, fresh, geoKey, useLocate } from "./places";
import { distanceKm, outliers, parseMapsLink } from "@/lib/geo";
import { api } from "@/lib/client/api";
import type { MapPin } from "./mini-map";

const MiniMap = dynamic(() => import("./mini-map").then((m) => m.MiniMap), { ssr: false, loading: () => <div className="h-full w-full animate-pulse rounded-xl bg-surface2" /> });

/** The itinerary as one card per day, each with a map of where that day's places are. */
export function DayCards({ onEdit }: { onEdit: (day: number) => void }) {
  const { trip } = useTrip();
  const loc = useLocate();
  const asked = useRef(false);
  // locate what isn't on the map yet, once per visit to this view
  useEffect(() => {
    if (asked.current || !loc.missing.length) return;
    asked.current = true;
    void loc.run();
  }, [loc.missing.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      {(loc.state || loc.err || loc.missing.length > 0) && (
        <div className="no-print flex flex-wrap items-center gap-2 text-xs text-muted">
          {loc.state ? (
            <><Loader2 className="size-3.5 animate-spin" />Putting places on the maps… {loc.state.done} of {loc.state.of} (about a second each the first time)</>
          ) : loc.err ? <span className="text-bad">{loc.err}</span> : (
            <button onClick={() => void loc.run()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-accent hover:bg-surface2"><MapPinIcon className="size-3.5" />Find {loc.missing.length} more on the map</button>
          )}
        </div>
      )}
      {trip.days.map((d, i) => <DayCard key={d.id} d={d} i={i} locating={!!loc.state} onEdit={() => onEdit(i)} />)}
    </div>
  );
}

function DayCard({ d, i, locating, onEdit }: { d: Day; i: number; locating: boolean; onEdit: () => void }) {
  const { trip, fmt, cur, setTrip } = useTrip();
  const [big, setBig] = useState(false);
  const date = dayDate(trip.startDate, i);
  const city = dayCities(d.city)[0] ?? "";
  const hotelCity = baseCity(d.city);

  // number the day's located places in visiting order; flag ones far from the rest (probably the wrong place)
  const numbered = new Map<string, number>();
  const pins: MapPin[] = [];
  const located = d.entries.flatMap((e) => (e.kind === "activity" ? e.items.filter((it) => it.geo && fresh(it.geo, it.text, city)).map((it) => ({ id: it.id, lat: it.geo!.lat, lng: it.geo!.lng, fixed: !!it.geo!.fixed })) : []));
  const far = outliers(located);
  for (const l of located) if (l.fixed) far.delete(l.id); // you placed it yourself
  for (const e of d.entries) if (e.kind === "activity") for (const it of e.items) {
    if (it.geo && fresh(it.geo, it.text, city)) {
      const n = numbered.size + 1; numbered.set(it.id, n);
      pins.push({ lat: it.geo.lat, lng: it.geo.lng, kind: "place", n, label: it.text.trim(), sub: [e.time && fmtTime(e.time, fmt), e.title].filter(Boolean).join(" · "), approx: it.geo.approx && !it.geo.fixed, warn: far.has(it.id) });
    }
  }
  const [fixing, setFixing] = useState<string | null>(null);
  const centre = located.filter((l) => !far.has(l.id));
  const pick = (itemId: string, text: string, p: { lat: number; lng: number }) => {
    setTrip((t) => ({ ...t, days: t.days.map((x) => (x.id !== d.id ? x : { ...x, entries: x.entries.map((y) => (y.kind !== "activity" ? y : { ...y, items: y.items.map((z) => (z.id === itemId ? { ...z, geo: { lat: p.lat, lng: p.lng, q: geoKey(text, city), approx: false, fixed: true } } : z)) })) })) }));
    setFixing(null);
  };
  if (d.hotelGeo && fresh(d.hotelGeo, d.hotel, hotelCity)) pins.push({ lat: d.hotelGeo.lat, lng: d.hotelGeo.lng, kind: "hotel", label: d.hotel, sub: "Hotel", approx: d.hotelGeo.approx });
  const route = mapsDayRoute(d);
  const travelMins = d.entries.reduce((n, e) => n + (e.kind === "travel" ? travelMinutes(e) ?? 0 : 0), 0);

  return (
    <section id={`card-day-${i + 1}`} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface2/50 px-4 py-3">
        <span className="font-display text-2xl leading-none">Day {i + 1}</span>
        <span className="text-sm font-semibold">{fmtDay(date, { weekday: "short", day: "numeric", month: "short" })}</span>
        {d.city && <span className="rounded-full bg-sage/15 px-2.5 py-0.5 text-xs font-bold text-sage">{d.city}</span>}
        {travelMins > 0 && <span className="text-xs text-muted">{fmtDuration(travelMins)} travelling</span>}
        <span className="ml-auto flex items-center gap-1">
          {route && <a href={route} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-surface hover:text-ink"><ExternalLink className="size-3.5" />Directions</a>}
          <button onClick={onEdit} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-surface hover:text-ink"><Pencil className="size-3.5" />Edit</button>
        </span>
      </header>

      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(260px,42%)]">
        <div className="min-w-0 space-y-3">
          {d.hotel && <p className="flex items-center gap-1.5 text-sm text-muted"><BedDouble className="size-4 text-[#1a73e8]" />{d.hotel}</p>}
          {d.entries.length === 0 && <p className="text-sm text-muted">Nothing planned yet.</p>}
          <ol className="space-y-3">
            {d.entries.map((e) => e.kind === "travel" ? (
              <li key={e.id} className="flex items-start gap-2 text-sm text-sage">
                <ModeIcon mode={e.mode} className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">
                  {e.time && <b className="mr-1.5 tabular-nums">{fmtTime(e.time, fmt)}</b>}
                  <span className="italic">{[e.from, e.to].filter(Boolean).join(" → ") || MODE_LABEL[e.mode]}</span>
                  <span className="text-muted">
                    {e.service && ` · ${e.service}`}
                    {travelMinutes(e) != null && ` · ${e.minutesEstimate ? "≈" : ""}${fmtDuration(travelMinutes(e)!)}`}
                    {travelArrive(e) && ` · arrive ${fmtTime(travelArrive(e), fmt)}`}
                  </span>
                </span>
              </li>
            ) : (
              <li key={e.id}>
                <div className="text-sm">
                  {e.time && <b className="mr-1.5 tabular-nums">{fmtTime(e.time, fmt)}{e.endTime && `–${fmtTime(e.endTime, fmt)}`}</b>}
                  <span className="font-semibold">{e.title}</span>
                </div>
                {e.items.some((x) => x.text.trim()) && (
                  <ul className="mt-1 space-y-1">
                    {e.items.filter((x) => x.text.trim()).map((it) => {
                      const n = numbered.get(it.id);
                      const closed = closedOn(it, date);
                      return (
                        <li key={it.id} className="flex items-start gap-2 text-sm">
                          <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold", n ? "bg-[#ea4335] text-white" : "bg-surface2 text-muted")} aria-hidden>{n ?? "·"}</span>
                          <span className="min-w-0">
                            <a href={mapsSearch(it.text, city)} target="_blank" rel="noreferrer" className={cn("hover:underline", it.optional && "italic text-muted")}>{it.text}</a>
                            {it.cost != null && <span className="text-muted"> · {it.costEstimate ? "≈" : ""}{fmtMoney(it.cost, cur)}</span>}
                            {it.optional && <span className="text-xs text-muted"> · if there&apos;s time</span>}
                            {closed && <span className="block text-xs font-semibold text-bad"><TriangleAlert className="mr-1 inline size-3" />{closed}</span>}
                            {it.hours && !closed && <span className="block text-xs text-muted">Open {it.hours}</span>}
                            {far.has(it.id) && fixing !== it.id && (
                              <span className="block text-xs font-semibold text-[#b06f00]">
                                <TriangleAlert className="mr-1 inline size-3" />Far from this day&apos;s other places: maybe a different place with the same name.{" "}
                                <button onClick={() => setFixing(it.id)} className="underline hover:no-underline">Check it</button>
                              </span>
                            )}
                            {fixing === it.id && (
                              <FixPlace name={it.text.trim()} city={city} alts={dayCities(d.city).slice(1)} current={it.geo ?? null} centre={centre}
                                onPick={(p) => pick(it.id, it.text, p)} onClose={() => setFixing(null)} />
                            )}
                          </span>
                          {it.text.trim() && fixing !== it.id && (
                            <button onClick={() => setFixing(it.id)} title={n ? "Wrong place on the map? Pick the right one" : "Put this place on the map"} aria-label={`Wrong place on the map: ${it.text}`}
                              className="ml-auto mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-muted/60 hover:bg-surface2 hover:text-ink"><MapPinIcon className="size-3.5" /></button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          {d.notes && <p className="whitespace-pre-wrap text-sm text-muted">{d.notes}</p>}
        </div>

        <div className="min-w-0 space-y-3">
          {pins.length > 0 ? (
            <div className="relative h-64 md:h-72">
              <MiniMap pins={pins} className="h-full w-full" />
              <button onClick={() => setBig(true)} aria-label="Bigger map" className="absolute left-2 top-2 z-10 grid size-8 place-items-center rounded-md bg-white text-[#3c4043] shadow-[0_1px_4px_rgba(0,0,0,.3)] hover:bg-[#f1f3f4]"><Expand className="size-4" /></button>
            </div>
          ) : (
            <div className="grid h-40 place-items-center rounded-xl border border-dashed border-line px-4 text-center text-xs text-muted">
              {locating ? <span><Loader2 className="mr-1 inline size-3.5 animate-spin" />Finding this day&apos;s places on the map…</span> : "No places on the map for this day yet."}
            </div>
          )}
        </div>
      </div>

      {big && (
        <div role="dialog" aria-modal="true" aria-label={`Map of day ${i + 1}`} className="fixed inset-0 z-50 flex flex-col bg-black/50 p-3 sm:p-8" onClick={() => setBig(false)}>
          <div className="relative mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-surface shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <span className="font-semibold">Day {i + 1} · {fmtDay(date, { weekday: "short", day: "numeric", month: "short" })} · {d.city}</span>
              <button onClick={() => setBig(false)} aria-label="Close" className="ml-auto grid size-8 place-items-center rounded-lg hover:bg-surface2"><X className="size-4" /></button>
            </div>
            <MiniMap pins={pins} className="min-h-0 flex-1 rounded-none border-0" />
          </div>
        </div>
      )}
    </section>
  );
}

/** "Wrong place?": the places this name could mean, a different search, or a pasted map link. */
function FixPlace({ name, city, alts, current, centre, onPick, onClose }: {
  name: string; city: string; alts: string[]; current: { lat: number; lng: number } | null; centre: { lat: number; lng: number }[];
  onPick: (p: { lat: number; lng: number }) => void; onClose: () => void;
}) {
  const [q, setQ] = useState(name);
  const [list, setList] = useState<{ lat: number; lng: number; label: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const mid = centre.length ? { lat: centre.reduce((n, c) => n + c.lat, 0) / centre.length, lng: centre.reduce((n, c) => n + c.lng, 0) / centre.length } : null;
  const search = async (text: string) => {
    setBusy(true); setErr(null);
    try { setList((await api<{ candidates: { lat: number; lng: number; label: string }[] }>("/api/geo/candidates", { method: "POST", body: { q: text, city, alts } })).candidates); }
    catch (e) { setErr(e instanceof Error ? e.message : "Search failed"); }
    finally { setBusy(false); }
  };
  useEffect(() => { void search(name); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fromLink = parseMapsLink(link);
  const km = (p: { lat: number; lng: number }) => (mid ? distanceKm(p, mid) : null);
  return (
    <div className="mt-1.5 rounded-xl border border-line bg-surface2/60 p-2.5 text-xs">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="font-semibold">Which {name}?</span>
        <button onClick={onClose} aria-label="Close" className="ml-auto grid size-6 place-items-center rounded-md hover:bg-surface"><X className="size-3.5" /></button>
      </div>
      {busy ? <p className="text-muted"><Loader2 className="mr-1 inline size-3 animate-spin" />Looking up places called “{q}”…</p>
        : err ? <p className="text-bad">{err}</p>
        : list && list.length === 0 ? <p className="text-muted">No places found with that name. Try another spelling, or paste a Google Maps link below.</p>
        : list && (
          <ul className="space-y-1">
            {list.map((c, i) => {
              const isCurrent = !!current && distanceKm(c, current) < 0.15;
              const k = km(c);
              return (
                <li key={i}>
                  <button onClick={() => onPick(c)} className={cn("w-full rounded-lg border px-2 py-1.5 text-left hover:border-accent", isCurrent ? "border-accent/60 bg-accent/5" : "border-line bg-surface")}>
                    <span className="block font-medium text-ink">{c.label || `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`}</span>
                    <span className="text-muted">{k != null ? `${k < 1 ? "<1" : Math.round(k)} km from this day's other places` : ""}{isCurrent ? " · on the map now" : ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (q.trim()) void search(q.trim()); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search another name" placeholder="Search another name (e.g. add the area)"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 focus:border-accent focus:outline-none" />
        <button type="submit" disabled={busy || !q.trim()} className="h-8 rounded-lg border border-line bg-surface px-2.5 font-semibold hover:bg-surface2 disabled:opacity-50">Search</button>
      </form>
      <div className="mt-1.5 flex gap-1.5">
        <input value={link} onChange={(e) => setLink(e.target.value)} aria-label="Google Maps link" placeholder="…or paste a Google Maps link"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 focus:border-accent focus:outline-none" />
        <button onClick={() => fromLink && onPick(fromLink)} disabled={!fromLink} className="h-8 rounded-lg bg-accent px-2.5 font-semibold text-accentink disabled:opacity-40">Use</button>
      </div>
      {link && !fromLink && <p className="mt-1 text-muted">That link has no position in it. In Google Maps, open the place and copy the link from the address bar (it contains “@35.0…,135.8…”).</p>}
    </div>
  );
}
