import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { resolveRate } from "@/server/fx";
import { expenseInput } from "@/server/schemas";
import { validateLinks } from "@/server/expense-links";

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, expenseInput.partial());
  const ex = await db.travelExpense.findFirst({ where: { id: params.id, userId: user.id } });
  if (!ex) throw new HttpError(404, "Expense not found");
  await validateLinks(user.id, i.tripId, i.stopId);
  const amount = i.amount ?? ex.amount; const currency = i.currency ?? ex.currency;
  const rateChanged = i.currency !== undefined && i.currency !== ex.currency || i.fxRate != null;
  // Historical rate is preserved unless the user changes currency or explicitly supplies a new rate.
  const fx = rateChanged ? await resolveRate(user.id, currency, ex.homeCurrency, i.fxRate) : { rate: ex.fxRate, source: ex.fxSource, asOf: ex.fxRateDate };
  return db.travelExpense.update({
    where: { id: ex.id },
    data: { ...(i.tripId !== undefined && { tripId: i.tripId }), ...(i.stopId !== undefined && { stopId: i.stopId }), ...(i.category && { category: i.category }), ...(i.description && { description: i.description }),
      amount, currency, fxRate: fx.rate, fxRateDate: fx.asOf, fxSource: fx.source, amountHome: Math.round(amount * fx.rate * 100) / 100, ...(i.spentOn && { spentOn: new Date(i.spentOn) }) },
  });
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.travelExpense.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Expense not found");
  return { ok: true };
});
