"use client";
import { useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { type Geo, type List, baseCity } from "@/lib/itinerary";
import { NOT_A_PLACE } from "./lookups";
import { useTrip, type TripState } from "./context";

/** The cities a day is in: "Nagoya ⇄ Gifu" → [Gifu, Nagoya] (a day trip's places are at the far end). */
export function dayCities(city: string): string[] {
  const c = city.trim();
  if (!c) return [];
  if (/<->|⇄|↔/.test(c)) return c.split(/\s*(?:<->|⇄|↔)\s*/).map((s) => s.trim()).filter(Boolean).reverse();
  return c.split(/\s*(?:->|→|=>|–>)\s*/).map((s) => s.trim()).filter(Boolean);
}
/** v3: positions found before same-named places were told apart by the rest of the day get looked up again */
export const geoKey = (text: string, city: string) => `v3|${text.trim()}|${city.trim()}`.toLowerCase();
const unversioned = (q: string) => q.replace(/^v\d+\|/, "");
/** Located, and still for the same name (a renamed place is located again; one you placed yourself stays). */
export const fresh = (g: Geo | null | undefined, text: string, city: string): g is Geo =>
  !!g && (g.q === geoKey(text, city) || (!!g.fixed && unversioned(g.q) === unversioned(geoKey(text, city))));

/** group: places located together (a day's places, so same-named places can be told apart); day: its index */
type Target = { key: string; group: string; day: number; q: string; city: string; alts: string[]; apply: (t: TripState, g: Geo | null) => TripState };

/** Everything in the trip that should be on a map but isn't located yet. */
function targets(trip: TripState, onlyDays?: number[]): Target[] {
  const out: Target[] = [];
  trip.days.forEach((d, di) => {
    if (onlyDays && !onlyDays.includes(di)) return;
    const cs = dayCities(d.city);
    const city = cs[0] ?? "", alts = cs.slice(1);
    const hotelCity = baseCity(d.city);
    if (d.hotel.trim() && !fresh(d.hotelGeo, d.hotel, hotelCity)) {
      const q = d.hotel.trim();
      out.push({ key: `h:${d.id}`, group: `h:${d.id}`, day: -1, q, city: hotelCity, alts: [], apply: (t, g) => ({ ...t, days: t.days.map((x) => (x.id === d.id && x.hotel.trim() === q ? { ...x, hotelGeo: g ? { ...g, q: geoKey(q, hotelCity) } : null } : x)) }) });
    }
    for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      for (const it of e.items) {
        const q = it.text.trim();
        if (!q || NOT_A_PLACE.test(q) || fresh(it.geo, q, city)) continue;
        out.push({ key: `i:${it.id}`, group: `d:${d.id}`, day: di, q, city, alts, apply: (t, g) => ({ ...t, days: t.days.map((x) => (x.id !== d.id ? x : { ...x, entries: x.entries.map((y) => (y.kind !== "activity" ? y : { ...y, items: y.items.map((z) => (z.id === it.id && z.text.trim() === q ? { ...z, geo: g ? { ...g, q: geoKey(q, city) } : null } : z)) })) })) }) });
      }
    }
  });
  return out;
}

/**
 * Locate places on the map (OpenStreetMap through the server; ~1 s per new place, remembered after).
 * Places that can't be found are remembered for this visit so they aren't asked again.
 */
export function useLocate() {
  const { trip, setTrip } = useTrip();
  const latest = useRef(trip); latest.current = trip; // run() can be called from an older render (after shops were added)
  const failed = useRef(new Set<string>());
  const [state, setState] = useState<{ done: number; of: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const running = useRef(false);
  const missing = useMemo(() => targets(trip).filter((t) => !failed.current.has(t.key + t.q)), [trip, state]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (onlyDays?: number[]) => {
    if (running.current) return;
    await new Promise((r) => setTimeout(r, 0)); // let just-made changes render first
    const todo = targets(latest.current, onlyDays).filter((t) => !failed.current.has(t.key + t.q));
    if (!todo.length) return;
    running.current = true; setErr(null);
    let done = 0;
    setState({ done, of: todo.length });
    try {
      // one day at a time: the server picks, among same-named places, the ones that sit with the rest of that day
      const groups = [...new Map(todo.map((t) => [t.group, todo.filter((x) => x.group === t.group)])).values()];
      for (const group of groups) {
        const day = group[0].day;
        const d = day >= 0 ? latest.current.days[day] : undefined;
        const city = d ? dayCities(d.city)[0] ?? "" : "";
        const anchors = d ? d.entries.flatMap((e) => (e.kind === "activity" ? e.items.filter((it) => fresh(it.geo, it.text, city) && !group.some((t) => t.key === `i:${it.id}`)).map((it) => ({ lat: it.geo!.lat, lng: it.geo!.lng })) : [])) : [];
        let results: ({ lat: number; lng: number; approx?: boolean } | null)[] = [];
        for (let round = 0; round < 6; round++) { // the server answers what it managed in ~45 s; ask again for the rest
          const r = await api<{ results: ({ lat: number; lng: number; approx?: boolean } | null)[]; pending: boolean[] }>("/api/geo", {
            method: "POST", body: { places: group.slice(0, 30).map((t) => ({ q: t.q, city: t.city, alts: t.alts })), anchors },
          });
          results = r.results;
          if (!r.pending.some(Boolean)) break;
          setState({ done: done + r.pending.filter((x) => !x).length, of: todo.length });
        }
        const found: [Target, Geo][] = [];
        group.slice(0, 30).forEach((t, j) => {
          const p = results[j];
          if (p) found.push([t, { lat: p.lat, lng: p.lng, q: "", approx: !!p.approx }]); else failed.current.add(t.key + t.q);
        });
        done += group.length;
        if (found.length) setTrip((tr) => found.reduce((acc, [t, g]) => t.apply(acc, g), tr));
        setState({ done, of: todo.length });
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't locate places");
    } finally {
      running.current = false;
      setState(null);
    }
  };
  return { missing, state, err, run };
}

/** Lists that are food lists: named after a city in the trip, or holding shops. */
export function foodLists(trip: TripState): List[] {
  const cities = new Set(trip.days.flatMap((d) => dayCities(d.city)).map((c) => c.toLowerCase()));
  return trip.extras.lists.filter((l) => (l.shops?.length ?? 0) > 0 || cities.has(l.title.trim().toLowerCase()));
}
