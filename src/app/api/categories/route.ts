import { z } from "zod";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";

export const GET = route(async ({ user }) => db.placeCategory.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }));
export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }));
  return db.placeCategory.upsert({ where: { userId_name: { userId: user.id, name: i.name } }, update: i.color ? { color: i.color } : {}, create: { userId: user.id, name: i.name, color: i.color ?? "#64748b" } });
});
