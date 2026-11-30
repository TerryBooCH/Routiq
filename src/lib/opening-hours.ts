import type { Period } from "./hours";

const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function expandDays(sel: string): number[] | null {
  const out = new Set<number>();
  for (const part of sel.split(",")) {
    const p = part.trim();
    if (!p) continue;
    const m = p.match(/^([A-Z][a-z])(?:-([A-Z][a-z]))?$/);
    if (!m) return null;
    const a = DAYS.indexOf(m[1]); const b = m[2] ? DAYS.indexOf(m[2]) : a;
    if (a < 0 || b < 0) return null;
    for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
  }
  return [...out];
}

/**
 * Parses the common subset of OpenStreetMap's `opening_hours` syntax into Google-style periods
 * (day 0 = Sunday), so the rest of Routiq's scheduling logic can reuse one format.
 * Supported: "24/7", "Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off", several ranges "08:00-12:00,14:00-18:00",
 * overnight ranges. Anything fancier (sunrise/sunset, months, week numbers, public-holiday logic) returns null
 * = "unknown" — hours are never guessed.
 */
export function parseOsmOpeningHours(raw: string | null | undefined): Period[] | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;
  if (text === "24/7") return [{ open: { day: 0, hour: 0 } }];
  const byDay: (string[] | null)[] = Array.from({ length: 7 }, () => []);
  let any = false;
  for (const ruleRaw of text.split(";")) {
    const rule = ruleRaw.trim();
    if (!rule) continue;
    if (/^(PH|SH)\b/.test(rule)) continue; // holiday overrides are ignored (documented limitation)
    const m = rule.match(/^(?:((?:[A-Z][a-z](?:-[A-Z][a-z])?)(?:\s*,\s*[A-Z][a-z](?:-[A-Z][a-z])?)*)\s+)?(off|closed|[0-2]?\d:\d\d-[0-2]?\d:\d\d(?:\s*,\s*[0-2]?\d:\d\d-[0-2]?\d:\d\d)*)$/);
    if (!m) return null; // unsupported syntax → unknown
    const days = m[1] ? expandDays(m[1]) : [0, 1, 2, 3, 4, 5, 6];
    if (!days) return null;
    const rangesText = m[2];
    for (const d of days) byDay[d] = /^(off|closed)$/.test(rangesText) ? [] : rangesText.split(",").map((s) => s.trim());
    any = true;
  }
  if (!any) return null;
  const periods: Period[] = [];
  for (let d = 0; d < 7; d++) {
    for (const r of byDay[d] ?? []) {
      const [a, b] = r.split("-");
      const [ah, am] = a.split(":").map(Number); let [bh, bm] = b.split(":").map(Number);
      let closeDay = d;
      if (bh * 60 + bm <= ah * 60 + am) { closeDay = (d + 1) % 7; if (bh === 24) bh = 0; } // overnight / end-of-day
      else if (bh === 24) { closeDay = (d + 1) % 7; bh = 0; }
      periods.push({ open: { day: d, hour: ah, minute: am }, close: { day: closeDay, hour: bh, minute: bm } });
    }
  }
  return periods.length ? periods : null;
}
