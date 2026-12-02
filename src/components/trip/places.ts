"use client";
import { useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { type Day, type Geo, type List, type Shop, baseCity } from "@/lib/itinerary";
import { NEAR_KM, distanceKm, mealAt, type Meal } from "@/lib/geo";
import { NOT_A_PLACE } from "./lookups";
import { useTrip, type TripState } from "./context";

/** The cities a day is in: "Nagoya ⇄ Gifu" → [Gifu, Nagoya] (a day trip's places are at the far end). */
export function dayCities(city: string): string[] {
  const c = city.trim();
  if (!c) return [];
  if (/<->|⇄|↔/.test(c)) return c.split(/\s*(?:<->|⇄|↔)\s*/).map((s) => s.trim()).filter(Boolean).reverse();
  return c.split(/\s*(?:->|→|=>|–>)\s*/).map((s) => s.trim()).filter(Boolean);
}
const geoKey = (text: string, city: string) => `${text.trim()}|${city.trim()}`.toLowerCase();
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
  for (const l of trip.extras.lists) for (const s of l.shops ?? []) {
    if (s.geo) continue;
    const q = [s.name, s.address || s.area].filter(Boolean).join(", ");
    out.push({ key: `s:${s.id}`, q, city: l.title, alts: [], apply: (t, g) => ({ ...t, extras: { ...t.extras, lists: t.extras.lists.map((x) => (x.id !== l.id ? x : { ...x, shops: (x.shops ?? []).map((y) => (y.id === s.id ? { ...y, geo: g ? { ...g, q: geoKey(s.name, l.title) } : null } : y)) })) } }) });
  }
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

/* ------------------------------ food nearby ------------------------------ */

export type PlannedPlace = { name: string; day: number; geo: Geo; meal: Meal | null; time: string };

/** Every located place in the plan, with the meal its visit time suits. */
export function plannedPlaces(days: Day[]): PlannedPlace[] {
  const out: PlannedPlace[] = [];
  days.forEach((d, di) => {
    const cs = dayCities(d.city);
    for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      const time = e.endTime || e.time;
      for (const it of e.items) if (it.geo && fresh(it.geo, it.text, cs[0] ?? "")) out.push({ name: it.text.trim(), day: di, geo: it.geo, meal: time ? mealAt(time) : null, time });
    }
  });
  return out;
}

export type ShopNear = { place: PlannedPlace; km: number };
/** The planned places near a shop, closest first (within NEAR_KM). */
export function placesNear(shop: Pick<Shop, "geo">, planned: PlannedPlace[], maxKm = NEAR_KM): ShopNear[] {
  if (!shop.geo) return [];
  return planned.map((p) => ({ place: p, km: distanceKm(shop.geo!, p.geo) })).filter((x) => x.km <= maxKm).sort((a, b) => a.km - b.km);
}

/** Lists that are food lists: named after a city in the trip, or holding shops. */
export function foodLists(trip: TripState): List[] {
  const cities = new Set(trip.days.flatMap((d) => dayCities(d.city)).map((c) => c.toLowerCase()));
  return trip.extras.lists.filter((l) => (l.shops?.length ?? 0) > 0 || cities.has(l.title.trim().toLowerCase()));
}

/** Shops (from all food lists) near a day's planned places, closest first. */
export function shopsNearDay(trip: TripState, dayIndex: number, planned: PlannedPlace[]): { shop: Shop; list: string; near: ShopNear }[] {
  const today = planned.filter((p) => p.day === dayIndex);
  const out: { shop: Shop; list: string; near: ShopNear }[] = [];
  for (const l of foodLists(trip)) for (const s of l.shops ?? []) {
    const n = placesNear(s, today)[0];
    if (n) out.push({ shop: s, list: l.title, near: n });
  }
  return out.sort((a, b) => a.near.km - b.near.km);
}
