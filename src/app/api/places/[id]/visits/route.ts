import { z } from "zod";
import { visitInput } from "@/server/schemas";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { syncVisitedStatus } from "@/server/places";



export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, visitInput);
  const place = await db.place.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true } });
  if (!place) throw new HttpError(404, "Place not found");
  if (i.tripId && !(await db.trip.findFirst({ where: { id: i.tripId, userId: user.id }, select: { id: true } }))) throw new HttpError(404, "Trip not found");
  const v = await db.visit.create({ data: { ...i, visitedAt: new Date(i.visitedAt), userId: user.id, placeId: place.id } });
  if (i.rating) await db.place.update({ where: { id: place.id }, data: { personalRating: i.rating } });
  await syncVisitedStatus(place.id);
  return Response.json(v, { status: 201 });
});
