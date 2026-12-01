import { HttpError, route } from "@/lib/api";
import { db } from "@/lib/db";
import { parseDays, parseExtras, uid } from "@/lib/itinerary";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async ({ user, params }) => {
  const p = await db.tripPlan.findFirst({ where: { id: params.id, userId: user.id } });
  if (!p) throw new HttpError(404, "Trip not found");
  const days = parseDays(p.days).map((d) => ({ ...d, id: uid(), entries: d.entries.map((e) => ({ ...e, id: uid() })) }));
  const extras = parseExtras(p.extras);
  const copy = await db.tripPlan.create({
    data: { userId: user.id, title: `${p.title} (copy)`.slice(0, 200), startDate: p.startDate, days, extras: { ...extras, todos: extras.todos.map((t) => ({ ...t, done: false })) } },
    select: { id: true },
  });
  return copy;
}, { limit: 30 });
