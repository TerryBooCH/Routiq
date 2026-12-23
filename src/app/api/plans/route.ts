import { body, route, z } from "@/lib/api";
import { db } from "@/lib/db";
import { daysSchema, extrasSchema, newDay, parseDays } from "@/lib/itinerary";
import { parsePrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => {
  const plans = await db.tripPlan.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, startDate: true, days: true, updatedAt: true },
  });
  return plans.map((p) => ({
    id: p.id, title: p.title, updatedAt: p.updatedAt,
    startDate: p.startDate ? p.startDate.toISOString().slice(0, 10) : null,
    dayCount: Array.isArray(p.days) ? p.days.length : 0,
    cities: [...new Set(parseDays(p.days).map((d) => d.city.trim()).filter(Boolean))],
  }));
});

const createSchema = z.object({
  title: z.string().trim().min(1, "Give the trip a name").max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dayCount: z.number().int().min(1).max(120).default(3),
  city: z.string().trim().max(200).default(""),
  currency: z.string().trim().max(6).optional(),
  // import: full content
  days: daysSchema.min(1).optional(),
  extras: extrasSchema.optional(),
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, createSchema);
  const prefs = parsePrefs(user.prefs);
  const extras = input.extras ?? { currency: "", travellers: 1, todos: [], lists: [] };
  if (!extras.currency) extras.currency = input.currency ?? prefs.currency;
  const plan = await db.tripPlan.create({
    data: {
      userId: user.id,
      title: input.title,
      startDate: input.startDate ? new Date(`${input.startDate}T00:00:00Z`) : null,
      days: input.days ?? Array.from({ length: input.dayCount }, () => newDay(input.city)),
      extras,
    },
    select: { id: true },
  });
  return plan;
}, { limit: 60 });
