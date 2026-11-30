// Opening-hours periods (same shape as Google's regularOpeningHours.periods; parsed from OSM opening_hours); day: 0=Sunday.
export type Period = {
  open: { day: number; hour: number; minute?: number };
  close?: { day: number; hour: number; minute?: number };
};
export type HoursCheck =
  | { known: false }
  | { known: true; open: boolean; fullyClosedThatDay: boolean; windows: [number, number][] };

const WEEK = 7 * 1440;
const abs = (p: { day: number; hour: number; minute?: number }) => p.day * 1440 + p.hour * 60 + (p.minute ?? 0);

/** Does the place stay open for the whole interval [startMin, endMin] on weekday `dow` (minutes from local midnight)? */
export function checkHours(periods: Period[] | null | undefined, dow: number, startMin: number, endMin: number): HoursCheck {
  if (!periods || !Array.isArray(periods) || periods.length === 0) return { known: false };
  // 24/7 pattern: single period, open Sunday 00:00, no close
  if (periods.length === 1 && !periods[0].close) return { known: true, open: true, fullyClosedThatDay: false, windows: [[0, 1440]] };
  const dayStart = dow * 1440;
  const windows: [number, number][] = [];
  for (const p of periods) {
    if (!p.close) continue;
    let o = abs(p.open);
    let c = abs(p.close);
    if (c <= o) c += WEEK;
    for (const shift of [-WEEK, 0, WEEK]) {
      const so = o + shift - dayStart;
      const sc = c + shift - dayStart;
      if (sc > 0 && so < 1440 + 1440) windows.push([so, sc]);
    }
  }
  const dayWindows = windows.filter(([a, b]) => b > 0 && a < 1440);
  const inside = windows.some(([a, b]) => startMin >= a && endMin <= b);
  return { known: true, open: inside, fullyClosedThatDay: dayWindows.length === 0, windows: dayWindows.map(([a, b]) => [Math.max(a, 0), Math.min(b, 2880)] as [number, number]) };
}

export function openNow(periods: Period[] | null | undefined, dow: number, minutes: number): boolean | null {
  const r = checkHours(periods, dow, minutes, minutes);
  return r.known ? r.open : null;
}
