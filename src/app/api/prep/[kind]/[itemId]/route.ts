import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { PREP, prepSchemas } from "@/server/prep";

async function own(userId: string, kind: string, id: string) {
  const k = PREP[kind]; if (!k) throw new HttpError(404, "Unknown kind");
  const item = await (db as any)[k.model].findFirst({ where: { id, trip: { userId } } });
  if (!item) throw new HttpError(404, "Not found");
  return k;
}
export const PATCH = route<{ kind: string; itemId: string }>(async ({ req, user, params }) => {
  const k = await own(user.id, params.kind, params.itemId);
  const schema = (prepSchemas[params.kind] as z.ZodObject<any>).partial();
  return (db as any)[k.model].update({ where: { id: params.itemId }, data: k.coerce(await body(req, schema)) });
});
export const DELETE = route<{ kind: string; itemId: string }>(async ({ user, params }) => {
  const k = await own(user.id, params.kind, params.itemId);
  await (db as any)[k.model].delete({ where: { id: params.itemId } });
  return { ok: true };
});
