"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { type Geo, type List, isHotelStop, stays as staysOf } from "@/lib/itinerary";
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
    // the hotel isn't put on the map, so it isn't looked up either
    for (const e of d.entries) {
      if (e.kind !== "activity") continue;
      for (const it of e.items) {
        const q = it.text.trim();
        if (!q || NOT_A_PLACE.test(q) || isHotelStop(q, d.hotel) || fresh(it.geo, q, city)) continue;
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

/* ------------------------- food areas (no overlapping lists) ------------------------- */

export type PlaceArea = { town: string; region: string; regionKey: string; isRegion: boolean };
/** A place worth a food list: from a day's city ("day") or a stop named after a town ("stop", e.g. "Uji station"). */
/** here: for a stop on an "A → B" day, the city you're in at that point (A until a ride arrives in B) */
export type AreaCandidate = { q: string; city: string; from: "day" | "stop"; day?: number; here?: string };
/** One food list's worth of place: `title` names the list; `covers` = smaller places folded into it. */
export type FoodArea = { key: string; title: string; covers: string[]; names: string[] };

const SUFFIX = /\s+(?:station|stn|city|town|area|centre|center|downtown)$/i;
const PREFIX = /^(?:explore|visit|walk around|around|day trip to|trip to)\s+/i;
/** "Uji station" → "Uji", "Explore Kyoto" → "Kyoto" */
export const cleanTown = (s: string) => s.trim().replace(PREFIX, "").replace(SUFFIX, "").trim();
export const normPlace = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/\b(prefecture|city|town|village|ward|station|stn)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, "").trim();

/** Every place in the trip that could get a food list, in trip order: day cities, then stops named like a town. */
export function areaCandidates(trip: TripState): AreaCandidate[] {
  const out: AreaCandidate[] = [];
  const seen = new Set<string>();
  const add = (q: string, city: string, from: AreaCandidate["from"], day: number, here?: string) => {
    const k = normPlace(q);
    if (!k || seen.has(k)) return;
    seen.add(k); out.push({ q, city, from, day, here });
  };
  for (const [di, d] of trip.days.entries()) {
    const cs = dayCities(d.city);
    for (const c of cs) add(c, "", "day", di);
    const moving = cs.length > 1 && !/<->|⇄|↔/.test(d.city);
    let here = moving ? cs[0] : undefined;
    for (const e of d.entries) {
      if (e.kind === "travel") { if (moving && normPlace(e.to).includes(normPlace(cs[cs.length - 1]))) here = cs[cs.length - 1]; continue; }
      if (e.kind !== "activity") continue;
      const t = cleanTown(e.title.replace(/^alternative plan:?.*/i, ""));
      // a stop named after a town is one or two words ("Omi-Hachiman", "Gifu city"), not "Arrive and check in to hotel"
      if (!t || t.split(/\s+/).length > 3 || NOT_A_PLACE.test(t) || isHotelStop(t, d.hotel) || /[→⇄]|->/.test(t)) continue;
      add(t, cs[0] ?? "", "stop", di, here);
    }
  }
  return out;
}

/**
 * Group places into food areas that don't overlap. A region on the trip (e.g. Shiga) takes in every town
 * that lies inside it (Otsu, Omi-Hachiman, Hikone); other towns get their own list (Inuyama, Gifu, Uji);
 * names for the same town ("Gifu" and "Gifu city") become one. A stop only counts when it is named after
 * the town it's in (so "Fushimi Inari" doesn't make a list, but "Uji station" does). Places not looked up
 * yet: day cities keep a list of their own, stops are left out.
 */
export function groupAreas(cands: AreaCandidate[], found: Map<string, PlaceArea | null>): FoodArea[] {
  const areaFor = (c: AreaCandidate) => found.get(normPlace(c.q));
  // regions named in the trip, titled as you wrote them ("Shiga")
  const regionTitle = new Map<string, string>();
  for (const c of cands) { const a = areaFor(c); if (a?.isRegion && a.regionKey && !regionTitle.has(a.regionKey)) regionTitle.set(a.regionKey, cleanTown(c.q)); }
  const out = new Map<string, FoodArea>();
  const put = (key: string, title: string, name: string) => {
    let g = out.get(key);
    if (!g) { g = { key, title, covers: [], names: [] }; out.set(key, g); }
    if (!g.names.some((x) => normPlace(x) === normPlace(name))) g.names.push(name);
    if (normPlace(name) !== normPlace(g.title) && !g.covers.some((x) => normPlace(x) === normPlace(name))) g.covers.push(name);
  };
  for (const c of cands) {
    const a = areaFor(c);
    const name = cleanTown(c.q);
    if (!a) { if (c.from === "day") put(`n:${normPlace(c.q)}`, name, name); continue; }
    if (a.isRegion) { put(`r:${a.regionKey}`, regionTitle.get(a.regionKey)!, name); continue; }
    const town = a.town || name;
    const named = normPlace(name).startsWith(normPlace(town)) || normPlace(town).startsWith(normPlace(name));
    if (c.from === "stop" && !named) continue; // a sight, not a town
    const region = a.regionKey ? regionTitle.get(a.regionKey) : undefined;
    if (region) put(`r:${a.regionKey}`, region, name);
    else put(`t:${normPlace(town)}`, name, name);
  }
  return [...out.values()];
}

/**
 * The trip's food areas. Places are looked up once (OpenStreetMap, remembered on the server); until
 * then, and if that fails, each day city is its own area as before.
 */
export function useFoodAreas() {
  const { trip } = useTrip();
  const cands = useMemo(() => areaCandidates(trip), [trip]);
  const sig = cands.map((c) => `${normPlace(c.q)}@${normPlace(c.city)}`).join("|");
  const [found, setFound] = useState<Map<string, PlaceArea | null>>(() => new Map());
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const todo = cands.filter((c) => !found.has(normPlace(c.q)));
    if (!todo.length) return;
    let cancelled = false;
    setChecking(true);
    (async () => {
      let left = todo;
      for (let round = 0; round < 4 && left.length && !cancelled; round++) { // the server answers what it managed in ~40 s; ask again for the rest
        try {
          const r = await api<{ areas: (PlaceArea | null)[]; pending: boolean[] }>("/api/food/areas", { method: "POST", body: { places: left.slice(0, 60).map((c) => ({ q: c.q, city: c.from === "day" ? "" : c.city })) } });
          if (cancelled) return;
          const batch = left.slice(0, 60);
          setFound((m) => { const n = new Map(m); batch.forEach((c, i) => { if (!r.pending[i]) n.set(normPlace(c.q), r.areas[i]); }); return n; });
          left = [...batch.filter((_, i) => r.pending[i]), ...left.slice(60)];
          if (r.pending.every(Boolean)) break; // nothing got through (offline?): don't keep hammering
        } catch { break; }
      }
      if (!cancelled) setChecking(false);
    })();
    return () => { cancelled = true; setChecking(false); };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const areas = useMemo(() => groupAreas(cands, found), [cands, found]);
  const titles = trip.extras.lists.map((l) => l.title).join("\u0000");
  const plan = useMemo(() => foodPlan(trip.days, cands, found, titles.split("\u0000")), [trip.days, cands, found, titles]);
  return { areas, plan, checking };
}

/* ------------------------- food plan: big cities, then towns ------------------------- */

/** title: what its list is called; names: other names for the same place (so a list called either matches) */
export type FoodCity = { key: string; title: string; names: string[] };
/** a smaller place on the trip; parent: the big city it's listed under */
export type FoodTown = { key: string; title: string; names: string[]; parent: string };
export type FoodPlan = { cities: FoodCity[]; towns: FoodTown[] };

/**
 * Food lists, the way they're laid out:
 *   - big cities first: the places you stay (in trip order). Their lists hold only what's unique to them.
 *   - towns: smaller places you pass through or day-trip to (Hikone, Inuyama, Uji). They get a list only
 *     when they have food that's really theirs and rarely found in the big cities; each sits under the big
 *     city in the same prefecture / region, else the city you're staying in that day.
 * A town only counts once it has been looked up and is named after the town it's in (so "Fushimi Inari"
 * doesn't count, "Uji station" does); a day trip's far end ("Nagoya ⇄ Inuyama") counts straight away.
 */
export function foodPlan(days: TripState["days"], cands: AreaCandidate[], found: Map<string, PlaceArea | null>, listTitles: string[] = []): FoodPlan {
  const listed = new Set(listTitles.map(normPlace).filter(Boolean));
  const cities: FoodCity[] = [];
  const cityOfDay: string[] = [];
  const bigName = (c: string) => cleanTown(c);
  const addCity = (title: string) => {
    const t = bigName(title), k = normPlace(t);
    if (!k) return "";
    if (!cities.some((c) => c.key === k)) cities.push({ key: k, title: t, names: [t] });
    return k;
  };
  // where you sleep, in order; a day with no hotel (the last one) still has its city
  for (const s of staysOf(days)) addCity(s.city);
  days.forEach((d, i) => {
    const cs = dayCities(d.city);
    const base = cs[cs.length - 1] ?? ""; // "A → B": you end in B; "A ⇄ B" (listed far end first): you're based in A
    const k = normPlace(bigName(base));
    cityOfDay[i] = cities.some((c) => c.key === k) ? k : cityOfDay[i - 1] ?? "";
  });
  if (!cities.length) for (const d of days) for (const c of dayCities(d.city)) addCity(c);

  const regionOf = (name: string) => found.get(normPlace(name))?.regionKey || "";
  const towns: FoodTown[] = [];
  for (const c of cands) {
    const name = cleanTown(c.q), k = normPlace(name);
    if (!k || cities.some((x) => x.key === k)) continue;
    const a = found.get(normPlace(c.q));
    if (a === undefined && c.from === "stop" && !listed.has(k)) continue; // not looked up yet (unless it already has a food list)
    if (a?.isRegion) continue;
    if (a) {
      const town = a.town || name;
      const named = normPlace(name).startsWith(normPlace(town)) || normPlace(town).startsWith(normPlace(name));
      if (c.from === "stop" && !named) continue; // a sight, not a town
      // "Nagoya Station" is Nagoya: a big city already
      const tk = normPlace(town);
      const big = cities.find((x) => x.key === tk);
      if (big) { if (!big.names.some((n) => normPlace(n) === k)) big.names.push(name); continue; }
      const same = towns.find((t) => t.key === tk || t.key === k);
      if (same) { if (!same.names.some((n) => normPlace(n) === k)) same.names.push(name); continue; }
    }
    const region = a?.regionKey ?? "";
    const hereKey = c.here ? normPlace(cleanTown(c.here)) : "";
    const parent = (region && cities.find((x) => regionOf(x.title) === region)?.key) || (cities.some((x) => x.key === hereKey) ? hereKey : "") || cityOfDay[c.day ?? 0] || cities[0]?.key || "";
    towns.push({ key: k, title: name, names: [name], parent });
  }
  return { cities, towns };
}
