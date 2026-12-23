/**
 * Discover: what's popular in a city, from free sources. Shared by server and client (no network, no database).
 *
 *   Famous = how many travel guides name a place, plus how often its Wikipedia article is read.
 *   Buzz   = how many recent YouTube videos name it, plus video links you pasted yourself.
 *
 * Every number shown comes from counting in a source. The AI only reads names out of guides and videos;
 * a place that no source names, or that isn't found on a map, is never shown.
 */
import { distanceKm, type LatLng } from "@/lib/geo";
import { newActivity, newDay, newItem, type Activity, type Day } from "@/lib/itinerary";

export const CATEGORIES = ["sights", "food", "shops"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { sights: "Sights", food: "Food", shops: "Shops" };

export type CityRef = { key: string; name: string; country: string; cc: string; lat: number; lng: number };
export type Guide = { title: string; url: string };
export type Video = { title: string; url: string; channel: string; views: number; /** seconds into the video where the place comes up (from its chapters) */ at?: number };
export type SavedLink = { url: string; title: string; source: "tiktok" | "youtube" | "instagram" | "screenshot" | "text" };

export type RankedPlace = {
  key: string;
  name: string;
  local: string; // name in the local script, "" when unknown
  blurb: string;
  area: string; // neighbourhood
  lat: number; lng: number;
  photo: { url: string; page: string } | null;
  guides: Guide[];
  /** the most watched few; videoCount is how many name it */
  videos: Video[];
  videoCount: number;
  /** share of the recent videos that name it, weighted by views (0..1) */
  videoShare: number;
  wiki: { title: string; url: string; views: number } | null;
};

/** on: looked at. off: needs a key. failed: tried, didn't answer this time. */
export type SourceState = { state: "on" | "off" | "failed"; reason: string; total: number };
export type Ranking = {
  city: CityRef; category: Category; places: RankedPlace[];
  sources: { guides: SourceState; videos: SourceState; wiki: SourceState; ai: SourceState };
  /** names the guides or videos gave that couldn't be found on a map */
  unplaced: string[];
  /** something didn't answer: looked up again after an hour instead of two weeks */
  partial?: boolean;
  checkedAt: string;
};

export type PickState = "keep" | "skip" | "none";
export type UserPick = { placeKey: string; name: string; category: Category; state: PickState; lat: number; lng: number; blurb: string; area: string; photo: RankedPlace["photo"]; links: SavedLink[] };

/* ------------------------------- names ------------------------------- */

export const normName = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘'`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const placeKey = (s: string) => normName(s).replace(/\s+/g, "-").slice(0, 120);
export const cityKey = (name: string, cc: string) => `${placeKey(name)}|${cc.toLowerCase()}`;

/** "nagoya" → "Nagoya", "ho chi minh city" → "Ho Chi Minh City", "isle of man" → "Isle of Man". Capitals you typed stay. Same length as before. */
export const titleCase = (s: string) => s.replace(/[\p{L}\p{M}\p{N}'’.]+/gu, (w, at: number) =>
  at > 0 && /^(of|and|the)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toLocaleUpperCase("en").length === 1 ? w.charAt(0).toLocaleUpperCase("en") + w.slice(1) : w);

/** How much Buzz counts in the order, 0..100 (the rest is Famous). */
export const BALANCE = 45;

/** Words that are never a place's name on their own (an alias like "Castle" would match every guide). */
const GENERIC = new Set("airport aquarium arcade area bar bay beach bridge cafe canal castle cathedral center centre church city downtown eatery food garden gardens hill hotel island lake mall market monument mosque mountain museum neighborhood neighbourhood night market old town palace park pier plaza ramen restaurant river sea shop shopping shrine square station street sushi temple the theater theatre tower town village viewpoint zoo zoological".split(" "));
for (const w of ["night market", "old town", "food market", "city center", "city centre", "shopping street"]) GENERIC.add(w);

const isLatin = (s: string) => /^[\p{Script=Latin}\p{N}\p{M}\p{P}\p{S}\s]+$/u.test(s);

export type Needle = { kind: "word" | "cjk" | "caps"; v: string };
/** What to look for in a text to count it as naming this place. `not`: the city, the country. */
export function needles(names: string[], not: string[] = []): Needle[] {
  const banned = new Set(not.map(normName));
  const out = new Map<string, Needle>();
  const add = (n: Needle) => out.set(n.kind + n.v, n);
  for (const raw of names) {
    const s = raw.trim();
    if (!s) continue;
    if (!isLatin(s)) { const v = normName(s).replace(/ /g, ""); if (v.length >= 2 && !banned.has(normName(s))) add({ kind: "cjk", v }); continue; }
    if (/^[A-Z]{3,5}$/.test(s)) { add({ kind: "caps", v: s }); continue; } // "USJ": only in capitals, "met" isn't the MET
    for (const v of new Set([normName(s), normName(s.replace(/[-‐‑]/g, ""))])) {
      if (v.length < 4 || GENERIC.has(v) || banned.has(v)) continue;
      add({ kind: "word", v });
    }
  }
  return [...out.values()];
}

/** A text prepared once, then checked for many places. */
export type Haystack = { words: string; squashed: string; raw: string };
export const haystack = (s: string): Haystack => { const n = normName(s); return { words: ` ${n} `, squashed: n.replace(/ /g, ""), raw: s }; };
export const names = (h: Haystack, ns: Needle[]) => ns.some((n) =>
  n.kind === "word" ? h.words.includes(` ${n.v} `) : n.kind === "cjk" ? h.squashed.includes(n.v) : new RegExp(`(^|[^A-Za-z])${n.v}([^A-Za-z]|$)`).test(h.raw));

/* ------------------------------- scores ------------------------------- */

export type Tag = "Must-do" | "Trending" | "Classic" | "";
export type Scored = RankedPlace & { famous: number; buzz: number | null; tag: Tag; score: number; links: SavedLink[]; state: PickState };

/** 0..1 from a month of article reads: about 300 is nothing special, 100,000 is world famous. */
export const wikiScore = (views: number) => Math.min(1, Math.max(0, (Math.log10(Math.max(views, 1)) - 2.5) / 2.5));

export function famousRaw(p: Pick<RankedPlace, "guides" | "wiki">, guidesTotal: number, category: Category): number {
  const g = guidesTotal ? p.guides.length / guidesTotal : 0;
  // one or two guides say little; six or more say a lot
  const wg = 0.65 * Math.min(1, guidesTotal / 6);
  const w = p.wiki ? wikiScore(p.wiki.views) : 0;
  // famous sights have an article; good restaurants and shops usually don't, so a missing one isn't held against them
  if (!p.wiki && category !== "sights") return g * 0.9;
  return wg + 0.35 === 0 ? 0 : (wg * g + 0.35 * w) / (wg + 0.35);
}

/** Your own links count as videos too: a place you keep seeing should climb. */
export const buzzRaw = (videoShare: number, links: number, videosTotal: number) => Math.min(1, videoShare + (links * 1.5) / Math.max(videosTotal, 10));

/** 0..5 dots, measured against the most popular place in the city. */
export function dots(raw: number, top: number): number {
  if (raw <= 0) return 0;
  return Math.max(1, Math.min(5, Math.round((raw / Math.max(top, 0.25)) * 5)));
}

export function tagFor(famous: number, buzz: number | null): Tag {
  if (buzz == null) return famous >= 4 ? "Must-do" : "";
  if (famous >= 4 && buzz >= 3) return "Must-do";
  if (buzz >= 3 && buzz - famous >= 2) return "Trending";
  if (famous >= 3) return "Classic";
  return buzz > famous && buzz >= 3 ? "Trending" : "";
}

/** The list as shown: scores, your links added in, your keep / skip, best first. */
export function scorePlaces(r: { places: RankedPlace[]; category: Category; sources: Ranking["sources"] }, picks: UserPick[] = [], balance = BALANCE): Scored[] {
  const byKey = new Map(picks.filter((p) => p.category === r.category).map((p) => [p.placeKey, p]));
  const places = [...r.places];
  // places you found in a video that the guides and videos here don't have
  for (const p of byKey.values()) {
    if (p.links.length && !places.some((x) => x.key === p.placeKey)) {
      places.push({ key: p.placeKey, name: p.name, local: "", blurb: p.blurb, area: p.area, lat: p.lat, lng: p.lng, photo: p.photo, guides: [], videos: [], videoCount: 0, videoShare: 0, wiki: null });
    }
  }
  const wb = Math.min(100, Math.max(0, balance)) / 100;
  const gT = r.sources.guides.total, vT = r.sources.videos.total;
  const hasBuzz = r.sources.videos.state === "on" && vT > 0;
  const raws = places.map((p) => {
    const links = byKey.get(p.key)?.links ?? [];
    return { p, links, f: famousRaw(p, gT, r.category), b: hasBuzz || links.length ? buzzRaw(p.videoShare, links.length, vT) : null };
  });
  const topF = Math.max(0, ...raws.map((x) => x.f)), topB = Math.max(0, ...raws.map((x) => x.b ?? 0));
  return raws.map(({ p, links, f, b }) => {
    const famous = dots(f, topF), buzz = b == null ? null : dots(b, topB);
    const rf = topF ? f / topF : 0, rb = topB && b != null ? b / topB : 0;
    return { ...p, famous, buzz, links, state: byKey.get(p.key)?.state ?? "none" as PickState, tag: tagFor(famous, hasBuzz || links.length ? buzz : null), score: hasBuzz ? (1 - wb) * rf + wb * rb : rf + 0.2 * rb };
  }).sort((a, b) => b.score - a.score || b.famous - a.famous || a.name.localeCompare(b.name));
}

/** "10 of 11 guides, 31 of 48 videos": only the sources that were looked at. */
export function proofLine(p: Pick<Scored, "guides" | "videoCount" | "wiki" | "links">, s: Ranking["sources"]): string {
  const parts: string[] = [];
  if (s.guides.total > 1) parts.push(`${p.guides.length} of ${s.guides.total} guides`);
  else if (p.guides.length) parts.push(`In ${p.guides[0].title.split(":")[0]}`);
  if (s.videos.state === "on" && s.videos.total) parts.push(`${p.videoCount} of ${s.videos.total} videos`);
  if (p.links.length) parts.push(`${p.links.length} of your links`);
  if (!parts.length && p.wiki) parts.push(`${fmtCount(p.wiki.views)} Wikipedia reads a month`);
  return parts.join(", ") || "Why it's here";
}

export const fmtCount = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K` : String(Math.round(n)));
export const fmtAt = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };

/* --------------------------- countries --------------------------- */

export type CountryPlace = RankedPlace & { city: string };
export type Stop = { city: string; n: number; lat: number; lng: number };
export type CountryRanking = { name: string; cc: string; top: (CountryPlace & { tag: Tag })[]; stops: Stop[]; days: number; sources: Ranking["sources"]; checkedAt: string };

/** Shortest line through the stops (7 or fewer: every order is tried; more: nearest next). */
export function orderStops<T extends LatLng>(stops: T[]): T[] {
  if (stops.length < 3) return stops;
  const len = (xs: T[]) => xs.slice(1).reduce((s, x, i) => s + distanceKm(xs[i], x), 0);
  if (stops.length > 7) {
    let best: T[] = stops, bestLen = Infinity;
    for (const start of stops) {
      const left = stops.filter((s) => s !== start), path = [start];
      while (left.length) { const last = path[path.length - 1]; left.sort((a, b) => distanceKm(last, a) - distanceKm(last, b)); path.push(left.shift()!); }
      const l = len(path); if (l < bestLen) { best = path; bestLen = l; }
    }
    return best;
  }
  let best = stops, bestLen = Infinity;
  const go = (path: T[], rest: T[], l: number) => {
    if (l >= bestLen) return;
    if (!rest.length) { best = path; bestLen = l; return; }
    rest.forEach((r, i) => go([...path, r], rest.filter((_, j) => j !== i), l + (path.length ? distanceKm(path[path.length - 1], r) : 0)));
  };
  go([], stops, 0);
  return best;
}

/** Rough length of a trip that sees them all: two a day, plus half a day for each move. */
export const roughDays = (stops: { n: number }[]) => stops.reduce((s, x) => s + Math.max(1, Math.ceil(x.n / 2)), 0) + Math.round(Math.max(0, stops.length - 1) * 0.5);

/* --------------------------- into a trip --------------------------- */

export type Placed = LatLng & { key: string };

/** Split places into at most `days` groups of places that are close together, none much bigger than the rest. */
export function groupNearby<T extends Placed>(places: T[], days: number, perDay = 4): T[][] {
  const k = Math.min(Math.max(1, days), Math.max(1, Math.ceil(places.length / perDay)));
  if (k === 1 || places.length < 2) return places.length ? [places] : [];
  // start each group from a place far from the other groups
  const seeds: T[] = [places.reduce((a, b) => (sum(b) > sum(a) ? b : a))];
  function sum(p: T) { return places.reduce((s, q) => s + distanceKm(p, q), 0); }
  while (seeds.length < k) seeds.push(places.filter((p) => !seeds.includes(p)).reduce((a, b) => (near(b) > near(a) ? b : a)));
  function near(p: T) { return Math.min(...seeds.map((s) => distanceKm(p, s))); }
  const cap = Math.ceil(places.length / k) + 1;
  let groups: T[][] = [];
  let centres: LatLng[] = seeds;
  for (let round = 0; round < 6; round++) {
    groups = centres.map(() => []);
    // the clearest cases first, so a full group turns away the ones that hardly mind
    const order = [...places].sort((a, b) => gap(b) - gap(a));
    function gap(p: T) { const d = centres.map((c) => distanceKm(p, c)).sort((x, y) => x - y); return (d[1] ?? d[0]) - d[0]; }
    for (const p of order) {
      const by = centres.map((c, i) => ({ i, d: distanceKm(p, c) })).sort((x, y) => x.d - y.d);
      groups[(by.find((x) => groups[x.i].length < cap) ?? by[0]).i].push(p);
    }
    const next = groups.map((g, i) => (g.length ? { lat: g.reduce((s, p) => s + p.lat, 0) / g.length, lng: g.reduce((s, p) => s + p.lng, 0) / g.length } : centres[i]));
    if (next.every((c, i) => distanceKm(c, centres[i]) < 0.01)) break;
    centres = next;
  }
  return groups.filter((g) => g.length).map((g) => places.filter((p) => g.includes(p)));
}

export type ToAdd = { name: string; area: string; blurb: string; lat: number; lng: number; /** index of the day, or days.length and up for new days at the end */ day: number };

/** Append places to days of a trip, one block per day. Places a day already has are left alone. */
export function addPlaces(days: Day[], add: ToAdd[], city: string, geoKey: (text: string, city: string) => string, cityOf: (dayCity: string) => string): { days: Day[]; added: number } {
  const out = days.map((d) => d);
  const last = Math.max(-1, ...add.map((a) => a.day));
  while (out.length <= last) out.push(newDay(city));
  let added = 0;
  for (const i of [...new Set(add.map((a) => a.day))]) {
    const day = out[i].city.trim() ? out[i] : { ...out[i], city };
    const have = new Set(day.entries.flatMap((e) => (e.kind === "activity" ? [normName(e.title), ...e.items.map((x) => normName(x.text))] : [])));
    const fresh = add.filter((a) => a.day === i && !have.has(normName(a.name)));
    const base = cityOf(day.city);
    const block: Activity = { ...newActivity("", mainArea(fresh.map((a) => a.area)) || city), items: fresh.map((a) => ({ ...newItem(a.name), note: a.blurb, geo: { lat: a.lat, lng: a.lng, q: geoKey(a.name, base), approx: false } })) };
    added += fresh.length;
    out[i] = fresh.length ? { ...day, entries: [...day.entries, block] } : day;
  }
  return { days: out, added };
}
/** The neighbourhood most of them are in, or "" when they're spread out. */
function mainArea(xs: string[]): string {
  const n = new Map<string, number>();
  for (const x of xs) if (x.trim()) n.set(x.trim(), (n.get(x.trim()) ?? 0) + 1);
  const [top] = [...n].sort((a, b) => b[1] - a[1]);
  return top && top[1] * 2 > xs.length ? top[0] : "";
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
/** A file Google My Maps can import (Create a new map → Import). */
export function toKml(title: string, places: { name: string; blurb: string; lat: number; lng: number; category: Category }[]): string {
  const folder = (c: Category) => {
    const xs = places.filter((p) => p.category === c);
    return xs.length ? `<Folder><name>${CATEGORY_LABEL[c]}</name>${xs.map((p) => `<Placemark><name>${xml(p.name)}</name><description>${xml(p.blurb)}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`).join("")}</Folder>` : "";
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(title)}</name>${CATEGORIES.map(folder).join("")}</Document></kml>\n`;
}
