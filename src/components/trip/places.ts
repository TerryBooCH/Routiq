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
/** v2: positions found before day-trip / two-city days picked the best-known match get looked up again */
const geoKey = (text: string, city: string) => `v2|${text.trim()}|${city.trim()}`.toLowerCase();
/** Located, and still for the same name (a renamed place is located again). */
export const fresh = (g: Geo | null | undefined, text: string, city: string): g is Geo => !!g && g.q === geoKey(text, city);

type Target = { key: string; q: string; city: string; alts: string[]; apply: (t: TripState, g: Geo | null) => TripState };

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
      out.push({ key: `h:${d.id}`, q, city: hotelCity, alts: [], apply: (t, g) => ({ ...t, days: t.days.map((x) => (x.id === d.id && x.hotel.trim() === q ? { ...x, hotelGeo: g ? { ...g, q: geoKey(q, hotelCity) } : null } : x)) }) });
    }
    for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      for (const it of e.items) {
        const q = it.text.trim();
        if (!q || NOT_A_PLACE.test(q) || fresh(it.geo, q, city)) continue;
        out.push({ key: `i:${it.id}`, q, city, alts, apply: (t, g) => ({ ...t, days: t.days.map((x) => (x.id !== d.id ? x : { ...x, entries: x.entries.map((y) => (y.kind !== "activity" ? y : { ...y, items: y.items.map((z) => (z.id === it.id && z.text.trim() === q ? { ...z, geo: g ? { ...g, q: geoKey(q, city) } : null } : z)) })) })) }) });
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
      let queue = todo.slice();
      for (let round = 0; queue.length && round < 6; round++) {
        const next: Target[] = [];
        for (let i = 0; i < queue.length; i += 12) {
          const batch = queue.slice(i, i + 12);
          const r = await api<{ results: ({ lat: number; lng: number; approx?: boolean } | null)[]; pending: boolean[] }>("/api/geo", {
            method: "POST", body: { places: batch.map((t) => ({ q: t.q, city: t.city, alts: t.alts })) },
          });
          const found: [Target, Geo | null][] = [];
          batch.forEach((t, j) => {
            if (r.pending[j]) { next.push(t); return; }
            const p = r.results[j];
            if (!p) failed.current.add(t.key + t.q);
            found.push([t, p ? { lat: p.lat, lng: p.lng, q: "", approx: !!p.approx } : null]);
            done++;
          });
          if (found.length) setTrip((tr) => found.reduce((acc, [t, g]) => (g ? t.apply(acc, g) : acc), tr));
          setState({ done, of: todo.length });
        }
        queue = next;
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
