import { db } from "@/lib/db";
import { route } from "@/lib/api";

const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const GET = route(async ({ user, req }) => {
  const tripId = req.nextUrl.searchParams.get("tripId") ?? undefined;
  const rows = await db.travelExpense.findMany({ where: { userId: user.id, tripId }, orderBy: { spentOn: "asc" }, include: { trip: { select: { name: true } } } });
  const head = ["date", "trip", "category", "description", "amount", "currency", "fx_rate_to_home", "fx_source", "amount_home", "home_currency"];
  const csv = [head.join(","), ...rows.map((r) => [r.spentOn.toISOString().slice(0, 10), r.trip?.name, r.category, r.description, r.amount, r.currency, r.fxRate, r.fxSource, r.amountHome, r.homeCurrency].map(esc).join(","))].join("\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="routiq-expenses.csv"' } });
});
