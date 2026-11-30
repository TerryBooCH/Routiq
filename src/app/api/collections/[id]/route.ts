import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { placeInclude, toDto } from "@/server/places";
import { collectionInput } from "@/server/schemas";

export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const sort = req.nextUrl.searchParams.get("sort") ?? "manual";
  const c = await db.collection.findFirst({ where: { id: params.id, userId: user.id }, include: { places: { include: { place: { include: placeInclude } }, orderBy: { position: "asc" } } } });
  if (!c) throw new HttpError(404, "Collection not found");
  let places = c.places.map((cp) => ({ ...toDto(cp.place), addedAt: cp.addedAt }));
  if (sort === "name") places.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "rating") places.sort((a, b) => (b.gRating ?? 0) - (a.gRating ?? 0));
  if (sort === "added") places.sort((a, b) => +b.addedAt - +a.addedAt);
  return { id: c.id, name: c.name, description: c.description, notes: c.notes, tags: c.tags, cover: c.coverImage ? `/api/files/${c.coverImage}` : null, isDemo: c.isDemo, places };
});
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const i = await body(req, collectionInput.partial());
  const r = await db.collection.updateMany({ where: { id: params.id, userId: user.id }, data: i });
  if (!r.count) throw new HttpError(404, "Collection not found");
  return { ok: true };
});
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.collection.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Collection not found");
  return { ok: true };
});
