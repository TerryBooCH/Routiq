"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import { addPlaces, groupNearby, normName, type CityRef, type UserPick } from "@/lib/discover";
import { dayDate, fmtDay, newDay, type Day, type Extras } from "@/lib/itinerary";
import { Dialog, btnPrimary, btnSecondary, inputCls, labelCls } from "@/components/dialog";
import { DayPlate, Station } from "@/components/signs";
import { dayCities, geoKey } from "@/components/trip/places";

type TripLite = { id: string; title: string; dayCount: number; cities: string[] };
type Trip = { id: string; title: string; startDate: string | null; days: Day[]; extras: Extras; updatedAt: string };
const NEW = "new";
const cityOfDay = (c: string) => dayCities(c)[0] ?? "";
const inCity = (dayCity: string, city: string) => dayCities(dayCity).some((c) => { const a = normName(c), b = normName(city); return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `); });
const id = (p: UserPick) => `${p.category}:${p.placeKey}`;

/** Which day each place goes to: the trip's days in this city, near places together; no such days = new ones at the end. */
function suggest(days: Day[], city: string, places: UserPick[]): Record<string, number> {
  const here = days.flatMap((d, i) => (inCity(d.city, city) ? [i] : []));
  const empty = here.length ? [] : days.flatMap((d, i) => (!d.city.trim() ? [i] : []));
  const targets = here.length ? here : empty;
  const groups = groupNearby(places.map((p) => ({ key: id(p), lat: p.lat, lng: p.lng })), targets.length || Math.max(1, Math.ceil(places.length / 4)));
  const out: Record<string, number> = {};
  groups.forEach((g, i) => g.forEach((p) => { out[p.key] = targets[i] ?? days.length + (i - targets.length); }));
  return out;
}

export function TripDialog({ open, onClose, city, places }: { open: boolean; onClose: () => void; city: CityRef; places: UserPick[] }) {
  const router = useRouter();
  const [trips, setTrips] = useState<TripLite[] | null>(null);
  const [tripId, setTripId] = useState("");
  const [trip, setTrip] = useState<Trip | null>(null);
  const [to, setTo] = useState<Record<string, number>>({});
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; title: string; added: number; already: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTrips(null); setTrip(null); setDone(null); setErr(null); setBusy(false); setTitle(`${city.name} trip`);
    api<TripLite[]>("/api/plans").then((ts) => {
      setTrips(ts);
      setTripId((ts.find((t) => t.cities.some((c) => inCity(c, city.name))) ?? ts[0])?.id ?? NEW);
    }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load your trips"));
  }, [open, city]);

  useEffect(() => {
    if (!open || !tripId) return;
    if (tripId === NEW) { setTrip(null); setTo(suggest([], city.name, places)); return; }
    let gone = false;
    setTrip(null);
    api<Trip>(`/api/plans/${tripId}`).then((t) => { if (!gone) { setTrip(t); setTo(suggest(t.days, city.name, places)); } }).catch((e) => { if (!gone) setErr(e instanceof Error ? e.message : "Couldn't open that trip"); });
    return () => { gone = true; };
  }, [open, tripId]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = trip?.days ?? [];
  const lastUsed = Math.max(days.length - 1, ...Object.values(to));
  const options = Array.from({ length: Math.max(lastUsed + 1, days.length) + 1 }, (_, i) => i);
  const groups = useMemo(() => [...new Set(Object.values(to))].sort((a, b) => a - b).map((d) => ({ d, xs: places.filter((p) => to[id(p)] === d) })).filter((g) => g.xs.length), [to, places]);
  const dayName = (i: number) => {
    const d = trip ? dayDate(trip.startDate, i) : null;
    return `Day ${i + 1}${d ? `, ${fmtDay(d)}` : ""}${days[i]?.city ? `, ${days[i].city}` : ""}${i >= days.length && trip ? " (new)" : ""}`;
  };

  const save = async () => {
    setBusy(true); setErr(null);
    const add = places.map((p) => ({ name: p.name, area: p.area, blurb: p.blurb, lat: p.lat, lng: p.lng, day: to[id(p)] ?? 0 }));
    try {
      if (tripId === NEW) {
        const r = addPlaces([newDay(city.name)], add, city.name, geoKey, cityOfDay);
        const { id: made } = await api<{ id: string }>("/api/plans", { body: { title: title.trim() || `${city.name} trip`, days: r.days } });
        setDone({ id: made, title: title.trim() || `${city.name} trip`, added: r.added, already: 0 });
      } else {
        let t = trip!;
        for (let round = 0; ; round++) {
          const r = addPlaces(t.days, add, city.name, geoKey, cityOfDay);
          if (!r.added) { setDone({ id: t.id, title: t.title, added: 0, already: add.length }); break; }
          try {
            await api(`/api/plans/${t.id}`, { method: "PUT", body: { title: t.title, startDate: t.startDate, days: r.days, extras: t.extras, baseUpdatedAt: t.updatedAt } });
            setDone({ id: t.id, title: t.title, added: r.added, already: add.length - r.added }); break;
          } catch (e) {
            // changed on another device meanwhile: add to that version instead
            const current = e instanceof ApiError && e.status === 409 ? e.body?.current as Trip | undefined : undefined;
            if (!current || round > 2) throw e;
            t = current;
          }
        }
      }
      router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} title={done ? "Added" : "Add to a trip"}
      footer={done
        ? <><button onClick={onClose} className={btnSecondary}>Keep looking</button><Link href={`/trips/${done.id}`} className={btnPrimary}>Open {done.title}</Link></>
        : <button onClick={() => void save()} disabled={busy || !trips || (tripId !== NEW && !trip)} className={btnPrimary}>{busy && <Loader2 className="size-4 animate-spin" />}Add {places.length} place{places.length === 1 ? "" : "s"}</button>}>
      {done ? (
        <p className="flex items-start gap-3 py-2"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-good" /><span>{done.added > 0 ? `${done.added} place${done.added === 1 ? "" : "s"} added to ${done.title}.` : `${done.title} already has all of these on those days.`}{done.added > 0 && done.already > 0 && ` ${done.already} ${done.already === 1 ? "was" : "were"} already there.`} {done.added > 0 && "Drag them around in the plan, and add times when you're ready."}</span></p>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5"><span className={labelCls}>Trip</span>
              <select value={tripId} onChange={(e) => setTripId(e.target.value)} disabled={!trips} className={inputCls}>
                {!trips && <option value="">Loading…</option>}
                {trips?.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                {trips && <option value={NEW}>New trip</option>}
              </select></label>
            {tripId === NEW && <label className="block space-y-1.5"><span className={labelCls}>Name</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={inputCls} /></label>}
          </div>
          {trips && tripId !== NEW && !trip && !err && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Opening the trip…</p>}
          {(trip || tripId === NEW) && (
            <>
              <p className="text-sm text-muted">Places near each other are on the same day. Change any of them.</p>
              <ol className="space-y-4">
                {groups.map(({ d, xs }) => (
                  <li key={d}>
                    <DayPlate n={d + 1} date={trip ? dayDate(trip.startDate, d) : null} compact className="[&>div:last-child>span]:hidden" />
                    <ul className="relative mt-2">
                      <span className="absolute bottom-5 left-[17px] top-5 w-[3px] rounded-full bg-rail" aria-hidden />
                      {xs.map((p) => (
                        <li key={id(p)} className="flex items-center gap-3 py-1">
                          <span className="grid w-9 shrink-0 place-items-center"><Station /></span>
                          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span>{p.area && <span className="block truncate text-sm text-muted">{p.area}</span>}</span>
                          {/* the box says "Day 2"; the list it opens has the dates and cities */}
                          <span className="relative flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface pl-3 pr-2 text-sm font-semibold focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 hover:bg-surface2">
                            <span aria-hidden>Day {(to[id(p)] ?? 0) + 1}</span><ChevronDown className="size-4 text-muted" aria-hidden />
                            <select aria-label={`Day for ${p.name}`} value={to[id(p)]} onChange={(e) => setTo((t) => ({ ...t, [id(p)]: Number(e.target.value) }))} className="absolute inset-0 size-full cursor-pointer opacity-0">
                              {options.map((i) => <option key={i} value={i}>{dayName(i)}</option>)}
                            </select>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </>
          )}
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        </div>
      )}
    </Dialog>
  );
}
