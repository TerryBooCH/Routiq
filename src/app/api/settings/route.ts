import { body, route, z } from "@/lib/api";
import { db } from "@/lib/db";
import { parsePrefs, prefsSchema } from "@/lib/prefs";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => ({ name: user.name, email: user.email, prefs: parsePrefs(user.prefs) }));

const schema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  prefs: prefsSchema.partial().optional(),
});

export const PUT = route(async ({ user, req }) => {
  const input = await body(req, schema);
  const prefs = { ...parsePrefs(user.prefs), ...(input.prefs ?? {}) };
  const u = await db.user.update({ where: { id: user.id }, data: { name: input.name ?? user.name, prefs }, select: { name: true, email: true, prefs: true } });
  return { name: u.name, email: u.email, prefs: parsePrefs(u.prefs) };
});
