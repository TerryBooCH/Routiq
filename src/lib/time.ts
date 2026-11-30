import { fromZonedTime } from "date-fns-tz";

/** Local calendar parts of a UTC instant in a given IANA timezone. */
export function localParts(utc: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(utc).map((x) => [x.type, x.value]));
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    dow: dowMap[p.weekday as string],
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

/** Convert a local date (YYYY-MM-DD) + minutes-from-midnight in `tz` to a UTC Date. Minutes may exceed 1440. */
export function localToUtc(date: string, minutes: number, tz: string): Date {
  const extraDays = Math.floor(minutes / 1440);
  const m = minutes - extraDays * 1440;
  const d = addDays(date, extraDays);
  const hh = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(Math.round(m % 60)).padStart(2, "0");
  return fromZonedTime(`${d}T${hh}:${mm}:00`, tz);
}

export const fmtHM = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const parseHM = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };

export function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dateOnly = (d: Date | string) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10);
export function daysBetweenInclusive(start: string, end: string) {
  return Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000) + 1;
}
