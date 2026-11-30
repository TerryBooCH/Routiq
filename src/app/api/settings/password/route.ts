import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { hashPassword, verifyPassword } from "@/lib/auth";

export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ current: z.string().max(200), next: z.string().min(10).max(200) }));
  if (!(await verifyPassword(i.current, user.passwordHash))) throw new HttpError(403, "Current password is incorrect");
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(i.next) } });
  return { ok: true };
}, { limit: 20 });
