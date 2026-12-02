import { db } from "@/lib/db";
import { analyseDay, closedOn, costs, dayDate, parseDays, parseExtras, stays, travelMinutes, type Day, type Extras } from "@/lib/itinerary";

export type TripSummary = {
  id: string; title: string; startDate: string | null; dayCount: number; updatedAt: string;
  cities: string[]; currency: string;
  spots: number; legs: number; legsBooked: number; travelMinutes: number; clashes: number;
  /** index of the first day with a timing clash (-1 = none), so links can jump straight to it */
  firstClashDay: number;
  /** places planned on a day they're usually closed */
  closed: { place: string; day: number; why: string }[];
  cost: number; todosOpen: number; todosDone: number;
};

export function summarise(p: { id: string; title: string; startDate: Date | null; days: unknown; extras: unknown; updatedAt: Date }): TripSummary & { days: Day[]; extras: Extras } {
  const days = parseDays(p.days);
  const extras = parseExtras(p.extras);
  let spots = 0, legs = 0, legsBooked = 0, mins = 0, clashes = 0, firstClashDay = -1;
  const closed: TripSummary["closed"] = [];
  const start = p.startDate ? p.startDate.toISOString().slice(0, 10) : null;
  for (const [i, d] of days.entries()) {
    for (const e of d.entries) {
      if (e.kind === "travel") { legs++; if (e.booked) legsBooked++; mins += travelMinutes(e) ?? 0; }
      else {
        spots += e.items.filter((it) => it.text.trim()).length;
        for (const it of e.items) { const why = it.text.trim() ? closedOn(it, dayDate(start, i)) : ""; if (why) closed.push({ place: it.text.trim(), day: i, why }); }
      }
    }
    const n = analyseDay(d.entries).filter((g) => g?.kind === "clash").length;
    if (n && firstClashDay < 0) firstClashDay = i;
    clashes += n;
  }
  return {
    id: p.id, title: p.title, startDate: p.startDate ? p.startDate.toISOString().slice(0, 10) : null, dayCount: days.length,
    updatedAt: p.updatedAt.toISOString(),
    cities: stays(days).map((s) => s.city).filter((c, i, a) => c && c !== a[i - 1]),
    currency: extras.currency,
    spots, legs, legsBooked, travelMinutes: mins, clashes, firstClashDay, closed, cost: costs(days).total,
    todosOpen: extras.todos.filter((t) => !t.done).length, todosDone: extras.todos.filter((t) => t.done).length,
    days, extras,
  };
}

export async function listTrips(userId: string) {
  const plans = await db.tripPlan.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } });
  return plans.map(summarise);
}

