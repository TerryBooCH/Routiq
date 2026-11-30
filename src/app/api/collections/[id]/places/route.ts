import { z } from "zod";
import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";

async function own(userId: string, id: string) {
  const c = await db.collection.findFirst({ where: { id, userId }, select: { id: true } });
  if (!c) throw new HttpError(404, "Collection not found");
}
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const { placeIds } = await body(req, z.object({ placeIds: z.array(z.string()).min(1).max(200) }));
  await own(user.id, params.id);
  const valid = await db.place.findMany({ where: { id: { in: placeIds }, userId: user.id }, select: { id: true } });
  const max = await db.collectionPlace.aggregate({ where: { collectionId: params.id }, _max: { position: true } });
  await db.collectionPlace.createMany({ data: valid.map((p, i) => ({ collectionId: params.id, placeId: p.id, position: (max._max.position ?? -1) + 1 + i })), skipDuplicates: true });
  return { added: valid.length };
});
export const DELETE = route<{ id: string }>(async ({ req, user, params }) => {
  const { placeIds } = await body(req, z.object({ placeIds: z.array(z.string()).min(1) }));
  await own(user.id, params.id);
  await db.collectionPlace.deleteMany({ where: { collectionId: params.id, placeId: { in: placeIds } } });
  return { ok: true };
});
export const PUT = route<{ id: string }>(async ({ req, user, params }) => { // reorder
  const { placeIds } = await body(req, z.object({ placeIds: z.array(z.string()) }));
  await own(user.id, params.id);
  await db.$transaction(placeIds.map((placeId, position) => db.collectionPlace.updateMany({ where: { collectionId: params.id, placeId }, data: { position } })));
  return { ok: true };
});
