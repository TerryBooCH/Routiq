import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { body, query, route } from "@/lib/api";
import { placeInclude, placeInput, toDto, createPlace, statusEnum } from "@/server/places";
import { normaliseName } from "@/lib/normalise";

const qs = z.object({
  q: z.string().optional(), status: z.string().optional(), category: z.string().optional(), tag: z.string().optional(),
  country: z.string().optional(), collection: z.string().optional(), city: z.string().optional(),
  lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), radiusKm: z.coerce.number().optional(),
  sort: z.enum(["recent", "name", "distance", "rating"]).default("recent"),
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(40),
  visited: z.enum(["yes", "no"]).optional(), gid: z.string().optional(),
});

export const GET = route(async ({ req, user }) => {
  const f = query(req, qs);
  const where: Prisma.PlaceWhereInput = { userId: user.id };
  const and: Prisma.PlaceWhereInput[] = [];
  if (f.q) {
    const n = normaliseName(f.q);
    and.push({ OR: [{ normName: { contains: n } }, { name: { contains: f.q, mode: "insensitive" } }, { address: { contains: f.q, mode: "insensitive" } }, { tags: { some: { tag: { name: { contains: f.q, mode: "insensitive" } } } } }, { notes: { some: { body: { contains: f.q, mode: "insensitive" } } } }] });
  }
  if (f.status) { const st = f.status.split(",").map((s) => statusEnum.parse(s)); and.push({ statuses: { hasSome: st } }); }
  if (f.visited === "yes") and.push({ statuses: { has: "VISITED" } });
  if (f.visited === "no") and.push({ NOT: { statuses: { has: "VISITED" } } });
  if (f.category) and.push({ category: { name: { in: f.category.split(",") } } });
  if (f.tag) for (const t of f.tag.split(",")) and.push({ tags: { some: { tag: { name: t } } } });
  if (f.country) and.push({ country: { code: f.country.toUpperCase() } });
  if (f.city) and.push({ city: { name: f.city } });
  if (f.gid) and.push({ googlePlaceId: f.gid });
  if (f.collection) and.push({ collections: { some: { collectionId: f.collection } } });
  where.AND = and;

  let distances: Map<string, number> | null = null;
  if (f.lat != null && f.lng != null) {
    const rows = await db.$queryRaw<{ id: string; d: number }[]>`
      SELECT id, ST_Distance(geog, ST_SetSRID(ST_MakePoint(${f.lng}, ${f.lat}), 4326)::geography) AS d
      FROM "Place" WHERE "userId" = ${user.id}
      AND (${f.radiusKm ?? null}::float IS NULL OR ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${f.lng}, ${f.lat}), 4326)::geography, ${(f.radiusKm ?? 0) * 1000}))`;
    distances = new Map(rows.map((r) => [r.id, r.d]));
    and.push({ id: { in: [...distances.keys()] } });
  }
  const total = await db.place.count({ where });
  const orderBy: Prisma.PlaceOrderByWithRelationInput = f.sort === "name" ? { name: "asc" } : f.sort === "rating" ? { gRating: { sort: "desc", nulls: "last" } } : { createdAt: "desc" };
  let rows = await db.place.findMany({ where, include: placeInclude, orderBy: f.sort === "distance" ? undefined : orderBy, ...(f.sort === "distance" ? {} : { skip: (f.page - 1) * f.pageSize, take: f.pageSize }) });
  let items = rows.map((r) => ({ ...toDto(r), distanceM: distances?.get(r.id) ?? null }));
  if (f.sort === "distance" && distances) { items.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0)); items = items.slice((f.page - 1) * f.pageSize, f.page * f.pageSize); }
  return { items, total, page: f.page, pageSize: f.pageSize };
});

const createBody = placeInput.extend({ force: z.boolean().optional(), mergeIntoId: z.string().optional() });
export const POST = route(async ({ req, user }) => {
  const { force, mergeIntoId, ...input } = await body(req, createBody);
  const r = await createPlace(user.id, input, { force, mergeIntoId });
  return Response.json(r, { status: r.merged ? 200 : 201 });
});
