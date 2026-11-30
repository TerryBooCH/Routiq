import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";

export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const { body: text } = await body(req, z.object({ body: z.string().trim().min(1).max(5000) }));
  if (!(await db.place.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true } }))) throw new HttpError(404, "Place not found");
  return Response.json(await db.placeNote.create({ data: { placeId: params.id, body: text } }), { status: 201 });
});
