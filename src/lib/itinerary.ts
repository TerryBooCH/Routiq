import { z } from "zod";

/* ------------------------------------------------------------------ *
 * Itinerary shape (shared by server + client, stored as JSON).
 * Mirrors the Google Docs way of planning: a 2-column table, one row per day.
 *
 *  | Left                    | Right                                        |
 *  | 26 Dec Sat              | 8:00am  Nagoya                               |
 *  | Nagoya ⇄ Inuyama        |   • Atsuta Jingu                             |
 *  | 🏨 Hotel X              |   • Nagoya Castle (¥1,000)                   |
 *  |                         | 12:00pm 🚆 Nagoya → Inuyama · 30 min         |
 * ------------------------------------------------------------------ */

export const TRAVEL_MODES = ["walk", "train", "subway", "shinkansen", "bus", "car", "taxi", "flight", "ferry", "cablecar", "other"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];
export const MODE_LABEL: Record<TravelMode, string> = {
  walk: "Walk", train: "Train", subway: "Metro", shinkansen: "Shinkansen", bus: "Bus", car: "Drive", taxi: "Taxi",
  flight: "Flight", ferry: "Ferry", cablecar: "Ropeway", other: "Travel",
};
export const MODE_ICON: Record<TravelMode, string> = {
  walk: "🚶", train: "🚆", subway: "🚇", shinkansen: "🚄", bus: "🚌", car: "🚗", taxi: "🚕", flight: "✈️", ferry: "⛴️", cablecar: "🚡", other: "➡️",
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").or(z.literal(""));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal(""));
const text = (max: number) => z.string().max(max).default("");
const money = z.number().min(0).max(100_000_000).nullable().default(null);
const id = z.string().min(1).max(40);
const link = z.string().max(2000).default("").refine((s) => s === "" || /^https?:\/\//i.test(s), "Links must start with http(s)://");

/** One "- spot" bullet inside a time block. */
/** Where something is (looked up). q = what was looked up, so a renamed place gets located again. */
export const geoSchema = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  q: z.string().max(400).catch("").default(""), approx: z.boolean().catch(false).default(false),
  /** you picked this position yourself ("Wrong place?"): never moved automatically */
  fixed: z.boolean().catch(false).optional(),
}).nullable().catch(null).default(null);
export type Geo = NonNullable<z.infer<typeof geoSchema>>;

export const itemSchema = z.object({
  id,
  text: text(300),
  cost: money,
  costSource: link,                     // where the adult entry price was found
  /** price is the AI's own estimate, not checked online */
  costEstimate: z.boolean().catch(false).default(false),
  optional: z.boolean().default(false), // "maybe / if got time"
  note: text(1000),
  /** opening info (looked up): weekdays it's usually closed (0 = Sun), closure date ranges (MM-DD), hours */
  closedDays: z.array(z.number().int().min(0).max(6)).max(7).catch([]).default([]),
  closedRanges: z.array(z.object({ from: z.string().regex(/^\d{2}-\d{2}$/), to: z.string().regex(/^\d{2}-\d{2}$/) })).max(8).catch([]).default([]),
  hours: z.string().max(160).catch("").default(""),
  infoChecked: z.boolean().catch(false).default(false),
  geo: geoSchema,
});
export const activitySchema = z.object({
  id,
  kind: z.literal("activity"),
  time: time.default(""),
  endTime: time.default(""),
  title: text(300),
  items: z.array(itemSchema).max(60).default([]),
  notes: text(2000),
});
export const travelSchema = z.object({
  id,
  kind: z.literal("travel"),
  time: time.default(""),       // depart
  arrive: time.default(""),     // optional explicit arrival (local time)
  from: text(200),
  to: text(200),
  mode: z.enum(TRAVEL_MODES).catch("other").default("train"),
  minutes: z.number().int().min(0).max(60 * 48).nullable().default(null),
  /** minutes is an AI estimate (filled in automatically) */
  minutesEstimate: z.boolean().catch(false).default(false),
  service: text(200),           // "Willer bus WX716", "JR Hida 3"
  cost: money,
  link,
  booked: z.boolean().default(false),
  /** null = decide from the mode (public transport needs no ticket booked ahead). */
  needsBooking: z.boolean().nullable().catch(null).default(null),
  bookBy: date.default(""),
  costSource: link,             // where the adult fare was found
  notes: text(2000),
});
export const entrySchema = z.discriminatedUnion("kind", [activitySchema, travelSchema]);
export const daySchema = z.object({
  id,
  city: text(200),
  hotel: text(300),
  hotelGeo: geoSchema.optional(),
  notes: text(2000),
  entries: z.array(entrySchema).max(100).default([]),
});
export const daysSchema = z.array(daySchema).max(120);

export const todoSchema = z.object({ id, text: text(300), done: z.boolean().default(false), due: date.default(""), link, cost: money });
export const listItemSchema = z.object({
  id, text: text(300), done: z.boolean().default(false),
  /** short description (food lists: what the dish is), shown when the item is opened */
  desc: z.string().max(400).catch("").optional(),
  /** food lists: the dish's English Wikipedia article (for its photo) */
  wiki: z.string().max(300).catch("").optional(),
  /** food lists: a photo of the dish (Wikipedia); null = looked for, none found */
  photo: z.object({ url: z.string().url().max(1000).refine((u) => u.startsWith("https://")), page: z.string().url().max(1000) }).nullable().optional().catch(undefined),
});
/** A popular shop / restaurant for a food on a city's food list (looked up). */
export const shopSchema = z.object({
  id,
  name: text(200),
  food: text(200),       // which food it's known for (matches a list item's text)
  area: text(200),       // neighbourhood / landmark
  address: text(300),
  hours: text(160),
  price: text(80),       // "¥1,500–3,000 per person"
  note: text(300),       // what to order, queues…
  url: link,
  geo: geoSchema,
  done: z.boolean().catch(false).default(false), // been there
});
export const listSchema = z.object({
  id, title: text(120), items: z.array(listItemSchema).max(200).default([]),
  shops: z.array(shopSchema).max(120).optional().catch(undefined),
});
/** A flight there or home. Lives outside the day-by-day plan. */
export const flightSchema = z.object({
  id,
  leg: z.enum(["out", "back"]).catch("out").default("out"),
  airline: text(100),
  number: text(40),             // "SQ 618"
  from: text(200),
  to: text(200),
  departDate: date.catch("").default(""),
  departTime: time.catch("").default(""),
  arriveDate: date.catch("").default(""),
  arriveTime: time.catch("").default(""),
  bookingRef: text(60),
  notes: text(2000),
});
export const extrasSchema = z.object({
  currency: z.string().max(6).default(""),
  /** people travelling (entry prices are per adult) */
  travellers: z.number().int().min(1).max(50).catch(1).default(1),
  todos: z.array(todoSchema).max(300).default([]),
  lists: z.array(listSchema).max(60).default([]),
  /** undefined = never set (older trips): flights get lifted out of the first/last day once. */
  flights: z.array(flightSchema).max(20).optional(),
});

export type Item = z.infer<typeof itemSchema>;
export type Activity = z.infer<typeof activitySchema>;
export type Travel = z.infer<typeof travelSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type Day = z.infer<typeof daySchema>;
export type Todo = z.infer<typeof todoSchema>;
export type List = z.infer<typeof listSchema>;
export type Shop = z.infer<typeof shopSchema>;
export type Extras = z.infer<typeof extrasSchema>;
export type Flight = z.infer<typeof flightSchema>;
export const newFlight = (leg: Flight["leg"], p: Partial<Flight> = {}): Flight => ({
  id: uid(), leg, airline: "", number: "", from: "", to: "", departDate: "", departTime: "", arriveDate: "", arriveTime: "", bookingRef: "", notes: "", ...p,
});
/**
 * Older trips kept flights as rides inside day 1 / the last day.
 * Move flight rides from the first and last day into the flights list (once).
 */
export function liftFlights(days: Day[], startDate: string | null): { days: Day[]; flights: Flight[] } {
  const flights: Flight[] = [];
  if (!days.length) return { days, flights };
  const ends = new Set([0, days.length - 1]);
  const out = days.map((d, i) => {
    if (!ends.has(i)) return d;
    const leg: Flight["leg"] = i === 0 ? "out" : "back";
    const date = dayDate(startDate, i)?.toISOString().slice(0, 10) ?? "";
    const keep: Entry[] = [];
    for (const e of d.entries) {
      if (e.kind === "travel" && e.mode === "flight") {
        const arr = travelArrive(e);
        flights.push(newFlight(leg, {
          number: e.service, from: e.from, to: e.to, departDate: date, departTime: e.time, arriveTime: arr,
          arriveDate: arr && e.time && (toMin(arr) ?? 0) < (toMin(e.time) ?? 0) && date ? addDays(date, 1) : arr ? date : "",
          notes: e.notes,
        }));
      } else keep.push(e);
    }
    return keep.length === d.entries.length ? d : { ...d, entries: keep };
  });
  return { days: out, flights };
}
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function flightLine(f: Flight, tf: TimeFormat = "24h"): string {
  const when = (dt: string, t: string) => [dt ? fmtDay(new Date(`${dt}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short" }) : "", t ? fmtTime(t, tf) : ""].filter(Boolean).join(" ");
  return [
    `✈ ${[f.airline, f.number].filter(Boolean).join(" ")}`.trim(),
    [f.from, f.to].filter(Boolean).join(" → "),
    when(f.departDate, f.departTime) && `departs ${when(f.departDate, f.departTime)}`,
    when(f.arriveDate, f.arriveTime) && `arrives ${when(f.arriveDate, f.arriveTime)}`,
    f.bookingRef && `ref ${f.bookingRef}`,
  ].filter(Boolean).join("  ·  ");
}

export const planInputSchema = z.object({
  title: z.string().trim().min(1, "Give the trip a name").max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  days: daysSchema,
  extras: extrasSchema.default({ currency: "", travellers: 1, todos: [], lists: [] }),
});
export type PlanInput = z.infer<typeof planInputSchema>;

/** Parses stored JSON defensively: older/bad data never crashes the editor. */
export function parseDays(raw: unknown): Day[] {
  if (!Array.isArray(raw)) return [];
  const out: Day[] = [];
  for (const d of raw) {
    const r = daySchema.safeParse(d);
    if (r.success) { out.push(r.data); continue; }
    // salvage the day, dropping only the entries that don't validate
    const base = daySchema.safeParse({ ...(d as object), entries: [] });
    if (!base.success) continue;
    const entries = Array.isArray((d as { entries?: unknown }).entries) ? (d as { entries: unknown[] }).entries : [];
    out.push({ ...base.data, entries: entries.flatMap((e) => { const x = entrySchema.safeParse(e); return x.success ? [x.data] : []; }) });
  }
  return out;
}
export function parseExtras(raw: unknown): Extras {
  const r = extrasSchema.safeParse(raw ?? {});
  if (r.success) return r.data;
  // keep what we can: a bad flight shouldn't wipe the to-dos
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const part = <K extends keyof Extras>(k: K): Extras[K] | undefined => {
    const x = extrasSchema.shape[k].safeParse(o[k]); return x.success ? (x.data as Extras[K]) : undefined;
  };
  return { currency: part("currency") ?? "", travellers: part("travellers") ?? 1, todos: part("todos") ?? [], lists: part("lists") ?? [], flights: part("flights") ?? [] };
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
    : Math.random().toString(36).slice(2, 14);

export const newDay = (city = "", hotel = ""): Day => ({ id: uid(), city, hotel, notes: "", entries: [] });
export const newItem = (t = ""): Item => ({ id: uid(), text: t, cost: null, costSource: "", costEstimate: false, optional: false, note: "", closedDays: [], closedRanges: [], hours: "", infoChecked: false, geo: null });
export const newActivity = (t = "", title = ""): Activity => ({ id: uid(), kind: "activity", time: t, endTime: "", title, items: [], notes: "" });
export const newTravel = (t = "", from = "", mode: TravelMode = "train"): Travel => ({
  id: uid(), kind: "travel", time: t, arrive: "", from, to: "", mode, minutes: null, minutesEstimate: false, service: "", cost: null, link: "", booked: false, needsBooking: null, bookBy: "", costSource: "", notes: "",
});

/* ---------- time ---------- */
export const toMin = (hm: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const fromMin = (min: number) => {
  const x = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
export type TimeFormat = "12h" | "24h";
/** "14:30" → "2:30pm" (12h) or "14:30" (24h). */
export function fmtTime(hm: string, f: TimeFormat = "24h"): string {
  const m = toMin(hm);
  if (m == null) return "";
  if (f === "24h") return hm;
  const h = Math.floor(m / 60), mi = m % 60;
  return `${h % 12 || 12}:${String(mi).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

/** Lenient time parser for typing: "9", "930", "9:30", "09.30", "2pm", "2:15 pm", "1430" → "HH:MM". */
export function parseTime(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  const m = /^(\d{1,4})(?:[:.h](\d{2}))?(am?|pm?)?$/.exec(s);
  if (!m) return null;
  let h: number, min: number;
  if (m[2] != null) { h = Number(m[1]); min = Number(m[2]); }
  else if (m[1].length <= 2) { h = Number(m[1]); min = 0; }
  else { h = Number(m[1].slice(0, -2)); min = Number(m[1].slice(-2)); }
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3].startsWith("p") && h !== 12) h += 12;
    if (m[3].startsWith("a") && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return fromMin(h * 60 + min);
}

/** Lenient duration parser: "45", "45m", "1.5h", "1h30", "1h 30m", "2 hrs", "1:30", "6h 20m" → minutes. null = cleared, undefined = unparseable. */
export function parseDuration(raw: string): number | null | undefined {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)(?:m|min|mins|minutes?)?$/.exec(s))) return Number(m[1]);
  if ((m = /^(\d+(?:\.\d+)?)(?:h|hr|hrs|hours?)$/.exec(s))) return Math.round(Number(m[1]) * 60);
  if ((m = /^(\d+)(?:h|hr|hrs|hours?)(\d+)(?:m|min|mins|minutes?)?$/.exec(s))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = /^(\d+):(\d{2})$/.exec(s))) return Number(m[1]) * 60 + Number(m[2]);
  return undefined;
}

export const fmtDuration = (min: number | null | undefined) => {
  if (min == null) return "";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}`;
};

/** Travel duration: given minutes, else arrival − departure (wrapping past midnight). */
export function travelMinutes(t: Travel): number | null {
  if (t.minutes != null) return t.minutes;
  const a = toMin(t.time), b = toMin(t.arrive);
  if (a == null || b == null) return null;
  return (b - a + 1440) % 1440;
}
/** Arrival: explicit, else departure + duration. */
export function travelArrive(t: Travel): string {
  if (t.arrive) return t.arrive;
  const s = toMin(t.time);
  return s != null && t.minutes != null ? fromMin(s + t.minutes) : "";
}

/** When an entry is over: activity end, or travel arrival. */
export const entryEnd = (e: Entry) => (e.kind === "activity" ? e.endTime : travelArrive(e));
/** Suggested start for an entry added after `prev`. */
export const nextStart = (prev?: Entry) => (prev ? entryEnd(prev) || prev.time : "");
/** Where you are after `prev` (prefills a travel row's "from"). */
export function lastPlace(prev?: Entry): string {
  if (!prev) return "";
  if (prev.kind === "travel") return prev.to;
  const lastItem = [...prev.items].reverse().find((i) => i.text.trim() && !i.optional);
  return lastItem?.text || prev.title;
}

/** Stable sort by start time; untimed rows stay after their predecessor. Times far "earlier" count as after midnight. */
export function sortByTime(entries: Entry[]): Entry[] {
  let last = -1;
  const keyed = entries.map((e, i) => {
    let m = toMin(e.time);
    if (m != null && last >= 0 && m < last - 12 * 60) m += 1440; // 00:30 right after 22:00 = after midnight
    if (m != null) last = m;
    return { e, i, k: m ?? last };
  });
  return keyed.sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.e);
}

/* ---------- timeline analysis: gaps & clashes between rows ---------- */
export type Gap = { kind: "free" | "clash" | "tight"; minutes: number; at: string };
/**
 * For each entry i>0, compares when the previous row ends with when this one starts.
 *  - clash: starts before the previous row is over (e.g. sightseeing starts before the train arrives)
 *  - tight: 1–5 min to change between a travel leg and something else
 *  - free:  ≥ 30 min with nothing planned
 */
export function analyseDay(entries: Entry[]): (Gap | null)[] {
  return entries.map((e, i) => {
    if (i === 0) return null;
    const prev = entries[i - 1];
    const endHM = entryEnd(prev);
    let end = toMin(endHM), start = toMin(e.time);
    if (end == null || start == null) return null;
    const prevStart = toMin(prev.time);
    if (prevStart != null && end < prevStart) end += 1440;
    if (prevStart != null && start < prevStart - 12 * 60) start += 1440;
    const diff = start - end;
    if (diff < 0) return { kind: "clash", minutes: -diff, at: endHM };
    if (diff > 0 && diff <= 5 && (e.kind === "travel" || prev.kind === "travel")) return { kind: "tight", minutes: diff, at: endHM };
    if (diff >= 30) return { kind: "free", minutes: diff, at: endHM };
    return null;
  });
}

/* ---------- dates (UTC, date-only) ---------- */
export function dayDate(startDate: string | null, index: number): Date | null {
  if (!startDate) return null;
  const d = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + index);
  return d;
}
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const fmtDay = (d: Date | null, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  d ? d.toLocaleDateString("en-GB", { timeZone: "UTC", ...opts }) : "";
export const fmtRange = (startDate: string | null, n: number) => {
  const a = dayDate(startDate, 0);
  const b = dayDate(startDate, Math.max(0, n - 1));
  if (!a || !b) return "";
  const o: Intl.DateTimeFormatOptions = { timeZone: "UTC", day: "numeric", month: "short" };
  return n <= 1 ? fmtDay(a, { ...o, year: "numeric" }) : `${a.toLocaleDateString("en-GB", o)} – ${b.toLocaleDateString("en-GB", { ...o, year: "numeric" })}`;
};
/** Today as YYYY-MM-DD in the viewer's local time zone. */
export const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/* ---------- cities & stays ---------- */
/** "Osaka -> Shiga" → "Shiga" (where you end up); "Nagoya<->Inuyama" → "Nagoya" (day trip, back to base). */
export function baseCity(city: string): string {
  const c = city.trim();
  if (!c) return "";
  if (/<->|⇄|↔/.test(c)) return c.split(/\s*(?:<->|⇄|↔)\s*/)[0].trim();
  const parts = c.split(/\s*(?:->|→|=>|–>)\s*/).map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? c;
}
/** Modes you normally just turn up for (tap a card / buy at the machine). */
export const WALK_UP_MODES: readonly TravelMode[] = ["walk", "train", "subway", "car", "taxi", "cablecar", "other"];
/** Does this ride need a ticket booked ahead? Explicit choice wins, then mode. */
export function needsBooking(t: Pick<Travel, "booked" | "needsBooking" | "mode" | "bookBy">): boolean {
  if (t.booked) return true;
  if (t.needsBooking != null) return t.needsBooking;
  if (t.bookBy) return true;
  return !WALK_UP_MODES.includes(t.mode);
}
/** The last day of a multi-day trip is usually the flight home: no bed needed. */
export const isLastDay = (days: Day[], i: number) => days.length > 1 && i === days.length - 1;

export type Stay = { city: string; hotel: string; from: number; nights: number };
/** Consecutive days with the same base city + hotel collapse into one stay. */
export function stays(days: Day[]): Stay[] {
  const out: Stay[] = [];
  days.forEach((d, i) => {
    const city = baseCity(d.city), hotel = d.hotel.trim();
    if (!city && !hotel) return;
    if (isLastDay(days, i) && !hotel) return;
    const last = out[out.length - 1];
    if (last && last.city === city && last.hotel === hotel && last.from + last.nights === i) last.nights++;
    else out.push({ city, hotel, from: i, nights: 1 });
  });
  return out;
}

/* ---------- money ---------- */
export const fmtMoney = (n: number | null | undefined, cur: string) =>
  n == null ? "" : `${cur}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
/** "¥1,000" / "1000" → 1000; "" → null (cleared); garbage → undefined. */
export function parseMoney(raw: string): number | null | undefined {
  if (!raw.trim()) return null;
  const s = raw.replace(/[^\d.]/g, "");
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
export function costs(days: Day[]) {
  let spots = 0, transport = 0;
  for (const d of days) for (const e of d.entries) {
    if (e.kind === "travel") transport += e.cost ?? 0;
    else for (const it of e.items) spots += it.optional ? 0 : it.cost ?? 0;
  }
  return { spots, transport, total: spots }; // fares for getting around aren't tracked any more
}

/* ---------- Google Maps links (no API key needed) ---------- */
const GM_MODE: Partial<Record<TravelMode, string>> = { walk: "walking", car: "driving", taxi: "driving", train: "transit", subway: "transit", shinkansen: "transit", bus: "transit", ferry: "transit", cablecar: "transit" };
export function mapsDirections(from: string, to: string, mode: TravelMode): string | null {
  if (!from.trim() || !to.trim() || mode === "flight") return null;
  const p = new URLSearchParams({ api: "1", origin: from, destination: to });
  const m = GM_MODE[mode]; if (m) p.set("travelmode", m);
  return `https://www.google.com/maps/dir/?${p}`;
}
const withCity = (q: string, near: string) => (near && !q.toLowerCase().includes(near.toLowerCase()) ? `${q}, ${near}` : q);
export const mapsSearch = (q: string, near = "") => `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: withCity(q, near) })}`;
/** "Hotel", "Go to hotel", "Check in …" or the day's hotel itself: left off the day's map and route. */
export function isHotelStop(s: string, hotel = ""): boolean {
  const t = s.trim().toLowerCase();
  if (!t) return false;
  if (hotel.trim() && t === hotel.trim().toLowerCase()) return true;
  return /^(?:(?:go|back|return|head)\s+(?:back\s+)?to\s+)?(?:the\s+|my\s+)?hotel\b/.test(t) || /^check(?:\s|-)?(?:in|out)\b/.test(t);
}
/** All of a day's (non-optional) spots in order, as one Google Maps route (without the hotel). */
export function mapsDayRoute(d: Day): string | null {
  const near = baseCity(d.city);
  const stops: string[] = [];
  for (const e of d.entries) {
    if (e.kind === "travel") { if (e.to.trim() && !isHotelStop(e.to, d.hotel)) stops.push(e.to); continue; }
    const its = e.items.filter((i) => i.text.trim() && !i.optional && !isHotelStop(i.text, d.hotel));
    if (its.length) stops.push(...its.map((i) => withCity(i.text, near)));
    else if (e.title.trim() && !isHotelStop(e.title, d.hotel)) stops.push(e.title);
  }
  const s = stops.filter((x, i) => x !== stops[i - 1]).slice(0, 10);
  if (s.length < 2) return null;
  const p = new URLSearchParams({ api: "1", origin: s[0], destination: s[s.length - 1] });
  if (s.length > 2) p.set("waypoints", s.slice(1, -1).join("|"));
  return `https://www.google.com/maps/dir/?${p}`;
}

/* ---------- export (paste into Google Docs as a 2-column table) ---------- */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nl = (s: string) => esc(s).replace(/\n/g, "<br>");

export function travelLine(t: Travel, f: TimeFormat = "24h", _cur = ""): string { // eslint-disable-line @typescript-eslint/no-unused-vars
  const route = [t.from, t.to].filter(Boolean).join(" → ");
  const mins = travelMinutes(t);
  const arr = travelArrive(t);
  return [
    `${MODE_ICON[t.mode]} ${route || MODE_LABEL[t.mode]}`,
    t.service,
    mins != null ? `(${fmtDuration(mins)})` : "",
    arr ? `arrive ${fmtTime(arr, f)}` : "",
  ].filter(Boolean).join("  ");
}
export function itemLine(it: Item, cur = ""): string {
  return [it.optional ? "(maybe) " : "", it.text, it.cost != null ? ` (${it.costEstimate ? "≈" : ""}${fmtMoney(it.cost, cur)})` : ""].join("");
}

/* ---------- opening days ---------- */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const inRange = (md: string, r: { from: string; to: string }) => (r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to);
/** Why this place is probably closed on `date` (a trip day), or "" if it should be open. */
export function closedOn(it: Pick<Item, "closedDays" | "closedRanges">, date: Date | null): string {
  if (!date) return "";
  const wd = date.getUTCDay();
  const md = date.toISOString().slice(5, 10);
  const r = it.closedRanges.find((x) => inRange(md, x));
  if (r) return `Usually closed ${fmtMD(r.from)}${r.from === r.to ? "" : ` – ${fmtMD(r.to)}`}`;
  if (it.closedDays.includes(wd)) return `Usually closed on ${DAY_NAMES[wd]}s`;
  return "";
}
const fmtMD = (md: string) => new Date(`2000-${md}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
const timeLabel = (e: Entry, f: TimeFormat) => {
  const a = fmtTime(e.time, f);
  const b = e.kind === "activity" ? fmtTime(e.endTime, f) : "";
  return a && b ? `${a} – ${b}` : a;
};

export function toHtmlTable(title: string, startDate: string | null, days: Day[], f: TimeFormat = "12h", cur = "", flights: Flight[] = []): string {
  const fl = (leg: Flight["leg"], label: string) => {
    const xs = flights.filter((x) => x.leg === leg);
    return xs.length ? `<p><b>${label}</b><br>${xs.map((x) => esc(flightLine(x, f)) + (x.notes ? `<br><i>${nl(x.notes)}</i>` : "")).join("<br>")}</p>` : "";
  };
  const cell = "border:1px solid #000;padding:8px 10px;vertical-align:top;font-family:Arial,sans-serif;font-size:10.5pt;";
  const rows = days.map((d, i) => {
    const date = fmtDay(dayDate(startDate, i), { day: "numeric", month: "short", weekday: "short" });
    const left = [date ? esc(date) : `Day ${i + 1}`, d.city ? esc(d.city) : "", d.hotel ? `🏨 ${esc(d.hotel)}` : "", d.notes ? `<i>${nl(d.notes)}</i>` : ""]
      .filter(Boolean).join("<br><br>");
    const right = d.entries.map((e) => {
      const t = timeLabel(e, f);
      if (e.kind === "travel") {
        const notes = e.notes ? `<br>${nl(e.notes)}` : "";
        return `<p style="margin:0 0 8px">${t ? `<b>${esc(t)}:</b> ` : ""}<i>${esc(travelLine(e, f, cur))}</i>${notes}</p>`;
      }
      const items = e.items.filter((it) => it.text.trim());
      const list = items.length
        ? `<ul style="margin:2px 0 8px">${items.map((it) => `<li>${esc(itemLine(it, cur))}${it.note ? `<ul><li>${esc(it.note)}</li></ul>` : ""}</li>`).join("")}</ul>`
        : "";
      const notes = e.notes ? `<br>${nl(e.notes)}` : "";
      return `<p style="margin:0 0 ${list ? 0 : 8}px">${t ? `<b>${esc(t)}:</b> ` : ""}${esc(e.title)}${notes}</p>${list}`;
    }).join("");
    return `<tr><td style="${cell}width:28%;text-align:center">${left}</td><td style="${cell}">${right || "&nbsp;"}</td></tr>`;
  }).join("");
  return `<p><b>${esc(title)}</b></p>${fl("out", "Flight there")}<table style="border-collapse:collapse;width:100%"><tbody>${rows}</tbody></table>${fl("back", "Flight home")}`;
}

export function toPlainText(title: string, startDate: string | null, days: Day[], f: TimeFormat = "12h", cur = "", flights: Flight[] = []): string {
  const out = [title, ""];
  const fl = (leg: Flight["leg"], label: string) => {
    const xs = flights.filter((x) => x.leg === leg);
    if (!xs.length) return;
    out.push(label); xs.forEach((x) => { out.push(flightLine(x, f)); if (x.notes) out.push(`  ${x.notes}`); }); out.push("");
  };
  fl("out", "Flight there");
  days.forEach((d, i) => {
    const date = fmtDay(dayDate(startDate, i));
    out.push(`${date || `Day ${i + 1}`}${d.city ? ` · ${d.city}` : ""}`);
    if (d.hotel) out.push(`Hotel: ${d.hotel}`);
    if (d.notes) out.push(d.notes);
    d.entries.forEach((e) => {
      const t = timeLabel(e, f);
      if (e.kind === "travel") out.push(`${t ? `${t}: ` : ""}${travelLine(e, f, cur)}`);
      else {
        out.push(`${t ? `${t}: ` : ""}${e.title}`);
        e.items.filter((it) => it.text.trim()).forEach((it) => { out.push(`  - ${itemLine(it, cur)}`); if (it.note) out.push(`      - ${it.note}`); });
      }
      if (e.notes) out.push(`  ${e.notes.replace(/\n/g, "\n  ")}`);
    });
    out.push("");
  });
  fl("back", "Flight home");
  return out.join("\n");
}
