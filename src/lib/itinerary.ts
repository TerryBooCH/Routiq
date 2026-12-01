import { z } from "zod";

/* ------------------------------------------------------------------ *
 * Itinerary shape (shared by server + client, stored as JSON).
 *
 *  | Left column            | Right column                          |
 *  | Day 1 · Mon 12 Jan     | 09:00–11:00  Senso-ji                 |
 *  | Tokyo                  | 11:00  🚆 Asakusa → Ueno · 15 min      |
 *  | Hotel: Hotel Gracery   | 11:15–13:00  Ueno Park                |
 * ------------------------------------------------------------------ */

export const TRAVEL_MODES = ["walk", "train", "bus", "car", "taxi", "flight", "ferry", "other"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];
export const MODE_LABEL: Record<TravelMode, string> = {
  walk: "Walk", train: "Train", bus: "Bus", car: "Drive", taxi: "Taxi", flight: "Flight", ferry: "Ferry", other: "Travel",
};
export const MODE_ICON: Record<TravelMode, string> = {
  walk: "🚶", train: "🚆", bus: "🚌", car: "🚗", taxi: "🚕", flight: "✈️", ferry: "⛴️", other: "➡️",
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").or(z.literal(""));
const text = (max: number) => z.string().max(max).default("");

export const activitySchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.literal("activity"),
  time: time.default(""),
  endTime: time.default(""),
  title: text(300),
  notes: text(2000),
});
export const travelSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.literal("travel"),
  time: time.default(""),
  from: text(200),
  to: text(200),
  mode: z.enum(TRAVEL_MODES).default("train"),
  minutes: z.number().int().min(0).max(60 * 48).nullable().default(null),
  notes: text(2000),
});
export const entrySchema = z.discriminatedUnion("kind", [activitySchema, travelSchema]);
export const daySchema = z.object({
  id: z.string().min(1).max(40),
  city: text(200),
  hotel: text(300),
  notes: text(2000),
  entries: z.array(entrySchema).max(100).default([]),
});
export const daysSchema = z.array(daySchema).max(120);

export type Activity = z.infer<typeof activitySchema>;
export type Travel = z.infer<typeof travelSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type Day = z.infer<typeof daySchema>;

export const planInputSchema = z.object({
  title: z.string().trim().min(1, "Give the trip a name").max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  days: daysSchema,
});
export type PlanInput = z.infer<typeof planInputSchema>;

/** Parses stored JSON defensively — bad/legacy data never crashes the editor. */
export function parseDays(raw: unknown): Day[] {
  const r = daysSchema.safeParse(raw);
  return r.success ? r.data : [];
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 12)
    : Math.random().toString(36).slice(2, 14);

export const newDay = (city = "", hotel = ""): Day => ({ id: uid(), city, hotel, notes: "", entries: [] });
export const newActivity = (t = ""): Activity => ({ id: uid(), kind: "activity", time: t, endTime: "", title: "", notes: "" });
export const newTravel = (t = "", from = "", mode: TravelMode = "train"): Travel =>
  ({ id: uid(), kind: "travel", time: t, from, to: "", mode, minutes: null, notes: "" });

/* ---------- time helpers ---------- */
export const toMin = (hm: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const fromMin = (min: number) => {
  const x = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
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

export const fmtDuration = (min: number | null | undefined) => {
  if (min == null) return "";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
};

/** When an entry ends: activity end time, or travel start + duration. */
export function entryEnd(e: Entry): string {
  if (e.kind === "activity") return e.endTime;
  const s = toMin(e.time);
  return s != null && e.minutes != null ? fromMin(s + e.minutes) : "";
}

/** Suggested start time for an entry added after `prev`. */
export const nextStart = (prev?: Entry) => (prev ? entryEnd(prev) || prev.time : "");

/** Where the traveller is after `prev` (used to prefill a travel row's "from"). */
export const lastPlace = (prev?: Entry) => (!prev ? "" : prev.kind === "activity" ? prev.title : prev.to);

/** Stable sort by start time; entries without a time keep their relative position after the previous one. */
export function sortByTime(entries: Entry[]): Entry[] {
  let last = -1;
  const keyed = entries.map((e, i) => {
    const m = toMin(e.time);
    if (m != null) last = m;
    return { e, i, k: m ?? last };
  });
  return keyed.sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.e);
}

/* ---------- dates (all UTC, date-only) ---------- */
export function dayDate(startDate: string | null, index: number): Date | null {
  if (!startDate) return null;
  const d = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + index);
  return d;
}
export const fmtDay = (d: Date | null) =>
  d ? d.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
export const fmtRange = (startDate: string | null, n: number) => {
  const a = dayDate(startDate, 0);
  const b = dayDate(startDate, Math.max(0, n - 1));
  if (!a || !b) return "";
  const o: Intl.DateTimeFormatOptions = { timeZone: "UTC", day: "numeric", month: "short" };
  return n <= 1 ? fmtDay(a) : `${a.toLocaleDateString("en-GB", o)} – ${b.toLocaleDateString("en-GB", { ...o, year: "numeric" })}`;
};

/* ---------- export (paste into Google Docs as a 2-column table) ---------- */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nl = (s: string) => esc(s).replace(/\n/g, "<br>");

export function entryLine(e: Entry): string {
  if (e.kind === "activity") {
    const t = e.time && e.endTime ? `${e.time}–${e.endTime}` : e.time;
    return [t, e.title].filter(Boolean).join("  ");
  }
  const route = [e.from, e.to].filter(Boolean).join(" → ");
  const bits = [`${MODE_ICON[e.mode]} ${MODE_LABEL[e.mode]}`, route, fmtDuration(e.minutes)].filter(Boolean).join(" · ");
  return [e.time, bits].filter(Boolean).join("  ");
}

export function toHtmlTable(title: string, startDate: string | null, days: Day[]): string {
  const cell = "border:1px solid #999;padding:6px 8px;vertical-align:top;font-family:Arial,sans-serif;font-size:10.5pt;";
  const rows = days.map((d, i) => {
    const date = fmtDay(dayDate(startDate, i));
    const left = [
      `<b>Day ${i + 1}</b>${date ? `<br>${esc(date)}` : ""}`,
      d.city ? `<b>${esc(d.city)}</b>` : "",
      d.hotel ? `🏨 ${esc(d.hotel)}` : "",
      d.notes ? `<i>${nl(d.notes)}</i>` : "",
    ].filter(Boolean).join("<br>");
    const right = d.entries.map((e) => {
      const line = esc(entryLine(e));
      const notes = e.notes ? `<br><span style="color:#555">${nl(e.notes)}</span>` : "";
      return e.kind === "travel" ? `<div style="color:#555"><i>${line}</i>${notes}</div>` : `<div>${line}${notes}</div>`;
    }).join("");
    return `<tr><td style="${cell}width:30%">${left}</td><td style="${cell}">${right || "&nbsp;"}</td></tr>`;
  }).join("");
  return `<h2 style="font-family:Arial,sans-serif">${esc(title)}</h2><table style="border-collapse:collapse;width:100%"><tbody>${rows}</tbody></table>`;
}

export function toPlainText(title: string, startDate: string | null, days: Day[]): string {
  const out = [title, ""];
  days.forEach((d, i) => {
    const date = fmtDay(dayDate(startDate, i));
    out.push(`Day ${i + 1}${date ? ` — ${date}` : ""}${d.city ? ` — ${d.city}` : ""}`);
    if (d.hotel) out.push(`Hotel: ${d.hotel}`);
    if (d.notes) out.push(d.notes);
    d.entries.forEach((e) => { out.push(`  ${entryLine(e)}`); if (e.notes) out.push(`    ${e.notes.replace(/\n/g, "\n    ")}`); });
    out.push("");
  });
  return out.join("\n");
}
