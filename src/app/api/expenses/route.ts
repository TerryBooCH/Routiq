import { z } from "zod";
import { expenseInput } from "@/server/schemas";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { resolveRate } from "@/server/fx";
import { validateLinks } from "@/server/expense-links";




export const GET = route(async ({ user, req }) => {
  const sp = req.nextUrl.searchParams; const tripId = sp.get("tripId") ?? undefined;
  const rows = await db.travelExpense.findMany({ where: { userId: user.id, tripId }, orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }], take: 1000, include: { trip: { select: { name: true } } } });
  return rows.map((r) => ({ ...r, tripName: r.trip?.name ?? null, trip: undefined }));
});

export const POST = route(async ({ req, user }) => {
  const i = await body(req, expenseInput);
  await validateLinks(user.id, i.tripId, i.stopId);
  const home = user.homeCurrency;
  const fx = await resolveRate(user.id, i.currency, home, i.fxRate);
  const e = await db.travelExpense.create({
    data: { userId: user.id, tripId: i.tripId ?? null, stopId: i.stopId ?? null, category: i.category, description: i.description, amount: i.amount, currency: i.currency,
      fxRate: fx.rate, fxRateDate: fx.asOf, fxSource: fx.source, amountHome: Math.round(i.amount * fx.rate * 100) / 100, homeCurrency: home, spentOn: new Date(i.spentOn) },
  });
  return Response.json(e, { status: 201 });
});
