import { z } from "zod";
import { collectionInput } from "@/server/schemas";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";



export const GET = route(async ({ user }) => {
  const cs = await db.collection.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: { _count: { select: { places: true } }, places: { take: 4, orderBy: { position: "asc" }, select: { place: { select: { lat: true, lng: true } } } } } });
  return cs.map((c) => ({ id: c.id, name: c.name, description: c.description, tags: c.tags, isDemo: c.isDemo, count: c._count.places, cover: c.coverImage ? `/api/files/${c.coverImage}` : null }));
});
export const POST = route(async ({ req, user }) => {
  const i = await body(req, collectionInput);
  return Response.json(await db.collection.create({ data: { ...i, userId: user.id } }), { status: 201 });
});
