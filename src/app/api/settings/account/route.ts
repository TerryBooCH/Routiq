import { rm } from "fs/promises";
import path from "path";
import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { clearSession, verifyPassword } from "@/lib/auth";
import { UPLOAD_DIR } from "@/lib/uploads";

// Permanent deletion: requires password + typed confirmation. Cascades remove all rows; uploaded files are deleted too.
export const DELETE = route(async ({ req, user }) => {
  const i = await body(req, z.object({ password: z.string().max(200), confirm: z.literal("DELETE") }));
  if (!(await verifyPassword(i.password, user.passwordHash))) throw new HttpError(403, "Password is incorrect");
  await db.user.delete({ where: { id: user.id } });
  await rm(path.join(UPLOAD_DIR(), user.id), { recursive: true, force: true });
  await clearSession();
  return { ok: true };
}, { limit: 5 });
