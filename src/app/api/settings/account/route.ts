import { body, HttpError, route, z } from "@/lib/api";
import { clearSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Permanently deletes the account and everything it owns (FKs cascade). */
export const DELETE = route(async ({ user, req }) => {
  const { password } = await body(req, z.object({ password: z.string().max(200) }));
  if (!(await verifyPassword(password, user.passwordHash))) throw new HttpError(400, "Password is wrong");
  await db.$executeRaw`DELETE FROM "User" WHERE "id" = ${user.id}`;
  await clearSession();
  return { ok: true };
}, { limit: 5 });
