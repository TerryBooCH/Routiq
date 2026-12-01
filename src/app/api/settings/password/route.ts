import { body, HttpError, route, z } from "@/lib/api";
import { hashPassword, setSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export const POST = route(async ({ user, req }) => {
  const input = await body(req, z.object({
    current: z.string().max(200),
    next: z.string().min(10, "New password must be at least 10 characters").max(200),
  }));
  if (!(await verifyPassword(input.current, user.passwordHash))) throw new HttpError(400, "Current password is wrong");
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.next) } });
  await setSession(user.id);
  return { ok: true };
}, { limit: 10 });
