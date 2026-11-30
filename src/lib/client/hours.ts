const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
type P = { open: { day: number; hour: number; minute?: number }; close?: { day: number; hour: number; minute?: number } };
const t = (h: number, m = 0) => `${String(h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
export function weekdayText(periods: P[] | null | undefined): string[] | null {
  if (!periods?.length) return null;
  if (periods.length === 1 && !periods[0].close) return DAYS.map((d) => `${d}: Open 24 hours`);
  return DAYS.map((d, i) => {
    const ps = periods.filter((p) => p.open.day === i && p.close).sort((a, b) => a.open.hour - b.open.hour);
    return `${d}: ${ps.length ? ps.map((p) => `${t(p.open.hour, p.open.minute)}–${t(p.close!.hour, p.close!.minute)}`).join(", ") : "Closed"}`;
  });
}
