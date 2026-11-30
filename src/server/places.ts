import { Prisma, PlaceStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { normaliseAddress, normaliseName, nameSimilarity } from "@/lib/normalise";
import { categoryFromGoogleTypes, categoryIdByName, tagIds, upsertCountryCity } from "./taxonomy";

export const statusEnum = z.nativeEnum(PlaceStatus);

export const placeInput = z.object({
  name: z.string().trim().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().max(500).nullish(),
  categoryId: z.string().nullish(),
  categoryName: z.string().max(60).nullish(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  statuses: z.array(statusEnum).optional(),
  personalRating: z.number().int().min(1).max(5).nullish(),
  priority: z.number().int().min(1).max(5).optional(),
  visitMinutes: z.number().int().min(5).max(1440).optional(),
  estCost: z.number().min(0).nullish(),
  costCurrency: z.string().length(3).nullish(),
  website: z.string().url().nullish().or(z.literal("")),
  socialRefs: z.array(z.string().max(300)).max(20).optional(),
  notes: z.string().max(5000).nullish(),
  timezone: z.string().nullish(),
  countryCode: z.string().length(2).nullish(),
  country: z.string().nullish(),
  city: z.string().nullish(),
  // External place-data snapshot (OpenStreetMap; fields are optional and never invented)
  googlePlaceId: z.string().max(300).nullish(),
  gRating: z.number().min(0).max(5).nullish(),
  gReviewCount: z.number().int().min(0).nullish(),
  gPriceLevel: z.number().int().min(0).max(4).nullish(),
  gTypes: z.array(z.string()).optional(),
  gOpeningHours: z.any().optional(),
  origin: z.enum(["USER", "GOOGLE", "IMPORT", "DEMO"]).optional(),
});
export type PlaceInput = z.infer<typeof placeInput>;

export const placeInclude = {
  category: true, tags: { include: { tag: true } }, city: true, country: true,
  collections: { include: { collection: { select: { id: true, name: true } } } },
  _count: { select: { visits: true, notes: true } },
} satisfies Prisma.PlaceInclude;
type PlaceRow = Prisma.PlaceGetPayload<{ include: typeof placeInclude }>;

export function toDto(p: PlaceRow) {
  return {
    id: p.id, name: p.name, address: p.address, lat: p.lat, lng: p.lng, origin: p.origin,
    statuses: p.statuses, category: p.category ? { id: p.category.id, name: p.category.name, color: p.category.color } : null,
    tags: p.tags.map((t) => t.tag.name), city: p.city?.name ?? null, country: p.country?.name ?? null, countryCode: p.country?.code ?? null,
    timezone: p.timezone, personalRating: p.personalRating, priority: p.priority, visitMinutes: p.visitMinutes,
    estCost: p.estCost, costCurrency: p.costCurrency, website: p.website, socialRefs: p.socialRefs,
    googlePlaceId: p.googlePlaceId, gRating: p.gRating, gReviewCount: p.gReviewCount, gPriceLevel: p.gPriceLevel,
    gTypes: p.gTypes, hasHours: !!p.gOpeningHours, visitCount: p._count.visits, noteCount: p._count.notes,
    collections: p.collections.map((c) => c.collection), createdAt: p.createdAt,
  };
}
export type PlaceDto = ReturnType<typeof toDto>;

export type DupMatch = { id: string; name: string; address: string | null; reasons: string[]; distanceM?: number };

/** Duplicate detection: 1) external place ID (OpenStreetMap) 2) coordinates 3) normalised name 4) address. */
export async function findDuplicates(userId: string, c: { googlePlaceId?: string | null; lat: number; lng: number; name: string; address?: string | null }, excludeId?: string): Promise<DupMatch[]> {
  const found = new Map<string, DupMatch>();
  const add = (id: string, name: string, address: string | null, reason: string, distanceM?: number) => {
    if (id === excludeId) return;
    const e = found.get(id) ?? { id, name, address, reasons: [], distanceM };
    if (!e.reasons.includes(reason)) e.reasons.push(reason);
    if (distanceM != null) e.distanceM = Math.min(e.distanceM ?? Infinity, distanceM);
    found.set(id, e);
  };
  if (c.googlePlaceId) {
    const r = await db.place.findFirst({ where: { userId, googlePlaceId: c.googlePlaceId }, select: { id: true, name: true, address: true } });
    if (r) add(r.id, r.name, r.address, "Same map place ID");
  }
  const near = await db.$queryRaw<{ id: string; name: string; address: string | null; d: number }[]>`
    SELECT id, name, address, ST_Distance(geog, ST_SetSRID(ST_MakePoint(${c.lng}, ${c.lat}), 4326)::geography) AS d
    FROM "Place" WHERE "userId" = ${userId}
      AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${c.lng}, ${c.lat}), 4326)::geography, 100)
    ORDER BY d LIMIT 10`;
  for (const n of near) {
    const sim = nameSimilarity(n.name, c.name);
    if (n.d <= 25) add(n.id, n.name, n.address, `Within ${Math.round(n.d)} m`, n.d);
    else if (sim >= 0.5) add(n.id, n.name, n.address, `Similar name, ${Math.round(n.d)} m away`, n.d);
  }
  const nn = normaliseName(c.name);
  if (nn) {
    const same = await db.place.findMany({ where: { userId, normName: nn }, select: { id: true, name: true, address: true, lat: true, lng: true }, take: 10 });
    for (const s of same) {
      const dLat = Math.abs(s.lat - c.lat), dLng = Math.abs(s.lng - c.lng);
      if (dLat < 0.25 && dLng < 0.25) add(s.id, s.name, s.address, "Same name");
    }
  }
  const na = normaliseAddress(c.address);
  if (na.length > 12) {
    const token = na.split(" ").sort((a, b) => b.length - a.length)[0];
    const cands = await db.place.findMany({ where: { userId, address: { contains: token, mode: "insensitive" } }, select: { id: true, name: true, address: true }, take: 500 });
    for (const s of cands) if (normaliseAddress(s.address) === na) add(s.id, s.name, s.address, "Same address");
  }
  return [...found.values()];
}

async function buildData(userId: string, i: PlaceInput) {
  const loc = await upsertCountryCity(userId, i.countryCode, i.country, i.city, i.timezone);
  let categoryId = i.categoryId ?? null;
  if (!categoryId) categoryId = await categoryIdByName(userId, i.categoryName ?? categoryFromGoogleTypes(i.gTypes ?? []));
  return {
    name: i.name, normName: normaliseName(i.name), address: i.address ?? null, lat: i.lat, lng: i.lng, timezone: i.timezone ?? null,
    categoryId, cityId: loc.cityId, countryId: loc.countryId,
    ...(i.statuses ? { statuses: [...new Set(i.statuses)] } : {}),
    personalRating: i.personalRating ?? null, ...(i.priority ? { priority: i.priority } : {}), ...(i.visitMinutes ? { visitMinutes: i.visitMinutes } : {}),
    estCost: i.estCost ?? null, costCurrency: i.costCurrency ?? null, website: i.website || null, ...(i.socialRefs ? { socialRefs: i.socialRefs } : {}),
    googlePlaceId: i.googlePlaceId ?? null, gRating: i.gRating ?? null, gReviewCount: i.gReviewCount ?? null, gPriceLevel: i.gPriceLevel ?? null,
    gTypes: i.gTypes ?? [], gOpeningHours: i.gOpeningHours ?? Prisma.DbNull, gFetchedAt: i.googlePlaceId ? new Date() : null,
    origin: i.origin ?? (i.googlePlaceId ? "GOOGLE" : "USER"),
  } satisfies Prisma.PlaceUncheckedCreateWithoutUserInput;
}

export async function createPlace(userId: string, i: PlaceInput, opts: { force?: boolean; mergeIntoId?: string } = {}) {
  if (opts.mergeIntoId) return { merged: true, place: await mergeIncoming(userId, opts.mergeIntoId, i) };
  if (!opts.force) {
    const dups = await findDuplicates(userId, i);
    if (dups.length) throw new HttpError(409, "Possible duplicate place", { duplicates: dups });
  }
  const data = await buildData(userId, i);
  const ids = await tagIds(userId, i.tags ?? []);
  const place = await db.place.create({
    data: { ...data, userId, statuses: data.statuses ?? ["WANT_TO_VISIT"], tags: { create: ids.map((tagId) => ({ tagId })) },
      ...(i.notes ? { notes: { create: { body: i.notes } } } : {}) },
    include: placeInclude,
  });
  return { merged: false, place: toDto(place) };
}

/** Merge an incoming (new) record's data into an existing place without losing personal data. */
async function mergeIncoming(userId: string, id: string, i: PlaceInput) {
  const ex = await db.place.findFirst({ where: { id, userId } });
  if (!ex) throw new HttpError(404, "Place not found");
  const ids = await tagIds(userId, i.tags ?? []);
  const loc = await upsertCountryCity(userId, i.countryCode, i.country, i.city, i.timezone);
  const updated = await db.place.update({
    where: { id },
    data: {
      statuses: [...new Set([...ex.statuses, ...(i.statuses ?? [])])],
      googlePlaceId: ex.googlePlaceId ?? i.googlePlaceId ?? null,
      gRating: i.gRating ?? ex.gRating, gReviewCount: i.gReviewCount ?? ex.gReviewCount, gPriceLevel: i.gPriceLevel ?? ex.gPriceLevel,
      gTypes: i.gTypes?.length ? i.gTypes : ex.gTypes,
      ...(i.gOpeningHours ? { gOpeningHours: i.gOpeningHours } : {}),
      address: ex.address ?? i.address ?? null, countryId: ex.countryId ?? loc.countryId, cityId: ex.cityId ?? loc.cityId,
      tags: { createMany: { data: ids.map((tagId) => ({ tagId })), skipDuplicates: true } },
      ...(i.notes ? { notes: { create: { body: i.notes } } } : {}),
    },
    include: placeInclude,
  });
  return toDto(updated);
}

export async function updatePlace(userId: string, id: string, i: Partial<PlaceInput>) {
  const ex = await db.place.findFirst({ where: { id, userId } });
  if (!ex) throw new HttpError(404, "Place not found");
  const data: Prisma.PlaceUncheckedUpdateInput = {};
  if (i.name !== undefined) { data.name = i.name; data.normName = normaliseName(i.name); }
  if (i.address !== undefined) data.address = i.address;
  if (i.lat !== undefined) data.lat = i.lat;
  if (i.lng !== undefined) data.lng = i.lng;
  if (i.statuses) data.statuses = [...new Set(i.statuses)];
  if (i.personalRating !== undefined) data.personalRating = i.personalRating;
  if (i.priority !== undefined) data.priority = i.priority;
  if (i.visitMinutes !== undefined) data.visitMinutes = i.visitMinutes;
  if (i.estCost !== undefined) data.estCost = i.estCost;
  if (i.costCurrency !== undefined) data.costCurrency = i.costCurrency;
  if (i.website !== undefined) data.website = i.website || null;
  if (i.socialRefs) data.socialRefs = i.socialRefs;
  if (i.timezone !== undefined) data.timezone = i.timezone;
  if (i.categoryId) data.categoryId = i.categoryId;
  else if (i.categoryName) data.categoryId = await categoryIdByName(userId, i.categoryName);
  if (i.tags) {
    const ids = await tagIds(userId, i.tags);
    await db.placeTag.deleteMany({ where: { placeId: id } });
    await db.placeTag.createMany({ data: ids.map((tagId) => ({ placeId: id, tagId })) });
  }
  const p = await db.place.update({ where: { id }, data, include: placeInclude });
  return toDto(p);
}

/** Merge `sourceId` into `targetId`: re-parent visits/stops/notes/tags/collections, union statuses, delete source. */
export async function mergePlaces(userId: string, targetId: string, sourceId: string) {
  if (targetId === sourceId) throw new HttpError(400, "Cannot merge a place into itself");
  const [t, s] = await Promise.all([
    db.place.findFirst({ where: { id: targetId, userId }, include: { tags: true, collections: true } }),
    db.place.findFirst({ where: { id: sourceId, userId }, include: { tags: true, collections: true } }),
  ]);
  if (!t || !s) throw new HttpError(404, "Place not found");
  await db.$transaction(async (tx) => {
    await tx.visit.updateMany({ where: { placeId: sourceId }, data: { placeId: targetId } });
    await tx.itineraryStop.updateMany({ where: { placeId: sourceId }, data: { placeId: targetId } });
    await tx.placeNote.updateMany({ where: { placeId: sourceId }, data: { placeId: targetId } });
    await tx.placePhoto.updateMany({ where: { placeId: sourceId }, data: { placeId: targetId } });
    const haveTags = new Set(t.tags.map((x) => x.tagId));
    await tx.placeTag.createMany({ data: s.tags.filter((x) => !haveTags.has(x.tagId)).map((x) => ({ placeId: targetId, tagId: x.tagId })) });
    const haveCols = new Set(t.collections.map((x) => x.collectionId));
    await tx.collectionPlace.createMany({ data: s.collections.filter((x) => !haveCols.has(x.collectionId)).map((x) => ({ placeId: targetId, collectionId: x.collectionId, position: x.position })) });
    const googlePlaceId = t.googlePlaceId ?? s.googlePlaceId;
    await tx.place.delete({ where: { id: sourceId } }); // frees unique(userId, googlePlaceId) before target takes it
    await tx.place.update({
      where: { id: targetId },
      data: {
        statuses: [...new Set([...t.statuses, ...s.statuses])], googlePlaceId,
        gRating: t.gRating ?? s.gRating, gReviewCount: t.gReviewCount ?? s.gReviewCount, gPriceLevel: t.gPriceLevel ?? s.gPriceLevel,
        gTypes: t.gTypes.length ? t.gTypes : s.gTypes, address: t.address ?? s.address, personalRating: t.personalRating ?? s.personalRating,
        countryId: t.countryId ?? s.countryId, cityId: t.cityId ?? s.cityId,
        ...(t.gOpeningHours ? {} : s.gOpeningHours ? { gOpeningHours: s.gOpeningHours as Prisma.InputJsonValue } : {}),
      },
    });
  });
  return toDto((await db.place.findUnique({ where: { id: targetId }, include: placeInclude }))!);
}

/** Visiting syncs status: recording a visit marks the place VISITED (and removes WANT_TO_VISIT/PLANNED). */
export async function syncVisitedStatus(placeId: string) {
  const p = await db.place.findUnique({ where: { id: placeId }, select: { statuses: true, _count: { select: { visits: true } } } });
  if (!p) return;
  const s = new Set(p.statuses);
  if (p._count.visits > 0) { s.add("VISITED"); s.delete("WANT_TO_VISIT"); s.delete("PLANNED"); }
  else s.delete("VISITED");
  await db.place.update({ where: { id: placeId }, data: { statuses: [...s] } });
}
