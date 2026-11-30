import { db } from "@/lib/db";
import { body, HttpError, route } from "@/lib/api";
import { placeInclude, placeInput, toDto, updatePlace } from "@/server/places";
import { z } from "zod";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const p = await db.place.findFirst({
    where: { id: params.id, userId: user.id },
    include: { ...placeInclude, notes: { orderBy: { createdAt: "desc" } }, photos: true, visits: { orderBy: { visitedAt: "desc" }, include: { photos: true } } },
  });
  if (!p) throw new HttpError(404, "Place not found");
  return {
    ...toDto(p), notes: p.notes, photos: p.photos.map((x) => ({ id: x.id, url: `/api/files/${x.file}`, caption: x.caption })),
    hours: p.gOpeningHours, visits: p.visits.map((v) => ({ ...v, photos: v.photos.map((x) => ({ id: x.id, url: `/api/files/${x.file}` })) })),
  };
});
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => updatePlace(user.id, params.id, await body(req, placeInput.partial().extend({ tags: z.array(z.string()).optional() }))));
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const r = await db.place.deleteMany({ where: { id: params.id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Place not found");
  return { ok: true };
});
