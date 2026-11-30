import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { ownTrip } from "@/server/trips";
import { PREP, prepSchemas } from "@/server/prep";

export const GET = route<{ id: string; kind: string }>(async ({ user, params }) => {
  await ownTrip(user.id, params.id);
  const k = PREP[params.kind]; if (!k) throw new HttpError(404, "Unknown kind");
  return (db as any)[k.model].findMany({ where: { tripId: params.id }, orderBy: { id: "asc" } });
});
export const POST = route<{ id: string; kind: string }>(async ({ req, user, params }) => {
  await ownTrip(user.id, params.id);
  const k = PREP[params.kind]; if (!k) throw new HttpError(404, "Unknown kind");
  const data = await body(req, prepSchemas[params.kind] as z.ZodType<Record<string, unknown>>);
  return Response.json(await (db as any)[k.model].create({ data: { ...k.coerce(data), tripId: params.id } }), { status: 201 });
});
