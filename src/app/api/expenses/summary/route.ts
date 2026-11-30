import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { storedRate } from "@/server/fx";

export const GET = route(async ({ user, req }) => {
  const tripId = req.nextUrl.searchParams.get("tripId") ?? undefined;
  const rows = await db.travelExpense.findMany({ where: { userId: user.id, tripId }, orderBy: { spentOn: "asc" } });
  const byCat: Record<string, number> = {}; const byDay: Record<string, number> = {}; const byCur: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    total += r.amountHome; byCat[r.category] = (byCat[r.category] ?? 0) + r.amountHome;
    const d = r.spentOn.toISOString().slice(0, 10); byDay[d] = (byDay[d] ?? 0) + r.amountHome; byCur[r.currency] = (byCur[r.currency] ?? 0) + r.amount;
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  let budget: null | { amount: number; currency: string; amountHome: number | null; utilisation: number | null; note?: string } = null;
  if (tripId) {
    const t = await db.trip.findFirst({ where: { id: tripId, userId: user.id } });
    if (t?.budget) {
      const fx = await storedRate(user.id, t.currency, user.homeCurrency);
      const bh = fx ? t.budget * fx.rate : null;
      budget = { amount: t.budget, currency: t.currency, amountHome: bh ? r2(bh) : null, utilisation: bh ? Math.round((total / bh) * 1000) / 10 : null, note: fx ? undefined : `No ${t.currency}→${user.homeCurrency} rate on record; add an expense in ${t.currency} or set a rate to compute utilisation.` };
    }
  }
  return {
    homeCurrency: user.homeCurrency, total: r2(total), count: rows.length,
    byCategory: Object.entries(byCat).map(([category, amount]) => ({ category, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
    byDay: Object.entries(byDay).map(([date, amount]) => ({ date, amount: r2(amount) })),
    byCurrency: Object.entries(byCur).map(([currency, amount]) => ({ currency, amount: r2(amount) })), budget,
  };
});
