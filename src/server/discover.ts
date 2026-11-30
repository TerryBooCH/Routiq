import { db } from "@/lib/db";
import { haversineMeters } from "@/lib/geo";
import { CATEGORY_BY_ID, DISCOVERY_CATEGORIES } from "@/lib/categories";
import { GoogleError, googleConfigured, nearbySearch, textSearch, type GPlace } from "@/lib/google";
import { buildAffinity, DEFAULT_WEIGHTS, rankPlace, type Weights } from "@/lib/ranking";
import { localParts } from "@/lib/time";
import { openNow } from "@/lib/hours";

export type DiscoverParams = {
  lat: number; lng: number; radiusM: number; categories: string[]; q?: string;
  minRating?: number; minReviews?: number; maxPrice?: number; openNow?: boolean;
  preset?: "hidden_gems" | "cheap_eats" | "popular";
  tag?: string; favouritesOnly?: boolean; visited?: "yes" | "no"; hideRejected?: boolean;
  sort?: "score" | "distance" | "rating" | "reviews"; limit?: number;
};

export async function getWeights(userId: string): Promise<Weights> {
  const p = await db.travelPreference.findUnique({ where: { userId } });
  return { ...DEFAULT_WEIGHTS, ...((p?.weights as Partial<Weights> | null) ?? {}) };
}

async function affinityFor(userId: string) {
  const hist = await db.place.findMany({ where: { userId, statuses: { hasSome: ["FAVOURITE", "VISITED"] } }, select: { gTypes: true, statuses: true }, take: 500 });
  return buildAffinity(hist.map((h) => ({ types: h.gTypes, statuses: h.statuses })));
}

export async function discover(userId: string, p: DiscoverParams) {
  const origin = { lat: p.lat, lng: p.lng };
  const weights = await getWeights(userId);
  const out: { error?: { code: string; message: string }; items: any[]; weights: Weights; source: string } = { items: [], weights, source: "google-places" };
  const cats = (p.categories.length ? p.categories : ["restaurants"]).map((id) => CATEGORY_BY_ID[id]).filter(Boolean);
  let raw: GPlace[] = [];
  const maxPrice = Math.min(...[p.maxPrice ?? 4, ...cats.map((c) => c.maxPrice ?? 4)]);

  if (!googleConfigured()) {
    out.error = { code: "not_configured", message: "Google Places is not configured (GOOGLE_MAPS_SERVER_KEY). Showing your saved places only." };
  } else {
    try {
      const jobs: Promise<GPlace[]>[] = [];
      if (p.q) jobs.push(textSearch(p.q, { center: origin, radiusM: p.radiusM, openNow: p.openNow, minRating: p.minRating }));
      else for (const c of cats) {
        if (c.types) jobs.push(nearbySearch(origin, p.radiusM, c.types, { rank: "POPULARITY" }));
        else if (c.text) jobs.push(textSearch(c.text, { center: origin, radiusM: p.radiusM, openNow: p.openNow, minRating: p.minRating }));
      }
      const results = await Promise.allSettled(jobs);
      const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      raw = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      if (failures.length === results.length && failures.length) {
        const e = failures[0].reason;
        out.error = e instanceof GoogleError ? { code: e.code, message: e.message } : { code: "upstream", message: "Google Maps request failed." };
      }
    } catch (e) {
      out.error = e instanceof GoogleError ? { code: e.code, message: e.message } : { code: "upstream", message: "Google Maps request failed." };
    }
  }

  // de-dup across category queries
  const uniq = new Map<string, GPlace>();
  for (const g of raw) if (!uniq.has(g.googlePlaceId)) uniq.set(g.googlePlaceId, g);
  const gids = [...uniq.keys()];
  const mine = gids.length ? await db.place.findMany({ where: { userId, googlePlaceId: { in: gids } }, include: { tags: { include: { tag: true } } } }) : [];
  const mineBy = new Map(mine.map((m) => [m.googlePlaceId!, m]));
  const affinity = await affinityFor(userId);
  const now = new Date();

  let items = [...uniq.values()].map((g) => {
    const d = haversineMeters(origin, g);
    const m = mineBy.get(g.googlePlaceId);
    const userTags = m?.tags.map((t) => t.tag.name) ?? [];
    const r = rankPlace({
      rating: g.rating, reviewCount: g.reviewCount, priceLevel: g.priceLevel, location: g, openNow: g.openNow, types: g.types,
      userTags, statuses: m?.statuses, personalRating: m?.personalRating,
    }, { origin, radiusMeters: p.radiusM, affinity, now }, weights);
    return {
      googlePlaceId: g.googlePlaceId, name: g.name, address: g.address, lat: g.lat, lng: g.lng, rating: g.rating ?? null, reviewCount: g.reviewCount ?? null,
      priceLevel: g.priceLevel ?? null, openNow: g.openNow, types: g.types, primaryType: g.primaryType ?? null, summary: g.summary ?? null,
      photoUrl: g.photoName ? `/api/google/photo?name=${encodeURIComponent(g.photoName)}` : null, distanceM: Math.round(d), website: g.website ?? null,
      score: r.score, factors: r.factors, excluded: r.excluded,
      saved: m ? { id: m.id, statuses: m.statuses, tags: userTags, personalRating: m.personalRating } : null,
      source: "google" as const,
    };
  });

  // filters
  items = items.filter((i) => i.distanceM <= p.radiusM * 1.02);
  if (p.hideRejected !== false) items = items.filter((i) => !i.excluded);
  if (p.minRating) items = items.filter((i) => i.rating != null && i.rating >= p.minRating!);
  if (p.minReviews) items = items.filter((i) => (i.reviewCount ?? 0) >= p.minReviews!);
  if (maxPrice < 4) items = items.filter((i) => i.priceLevel == null || i.priceLevel <= maxPrice);
  if (p.openNow) items = items.filter((i) => i.openNow === true);
  if (p.tag) items = items.filter((i) => i.saved?.tags.some((t) => t.toLowerCase() === p.tag!.toLowerCase()));
  if (p.favouritesOnly) items = items.filter((i) => i.saved?.statuses.includes("FAVOURITE"));
  if (p.visited === "yes") items = items.filter((i) => i.saved?.statuses.includes("VISITED"));
  if (p.visited === "no") items = items.filter((i) => !i.saved?.statuses.includes("VISITED"));
  // presets derive from Google metrics only; they are labelled as derived in the UI
  if (p.preset === "hidden_gems") items = items.filter((i) => i.rating != null && i.rating >= 4.5 && i.reviewCount != null && i.reviewCount >= 15 && i.reviewCount <= 800);
  if (p.preset === "cheap_eats") items = items.filter((i) => i.priceLevel != null && i.priceLevel <= 1);

  const sort = p.sort ?? "score";
  items.sort((a, b) =>
    sort === "distance" ? a.distanceM - b.distanceM
    : sort === "rating" ? (b.rating ?? 0) - (a.rating ?? 0)
    : sort === "reviews" ? (b.reviewCount ?? 0) - (a.reviewCount ?? 0)
    : b.score - a.score);
  out.items = items.slice(0, p.limit ?? 30);
  return out;
}

/** Saved places near a point — works without any Google access. */
export async function savedNearby(userId: string, lat: number, lng: number, radiusM: number, limit = 30) {
  const rows = await db.$queryRaw<{ id: string; d: number }[]>`
    SELECT id, ST_Distance(geog, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) AS d FROM "Place"
    WHERE "userId" = ${userId} AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography, ${radiusM})
    ORDER BY d LIMIT ${limit}`;
  if (!rows.length) return [];
  const { placeInclude, toDto } = await import("./places");
  const places = await db.place.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: placeInclude });
  const by = new Map(places.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...toDto(by.get(r.id)!), distanceM: Math.round(r.d) }));
}

export { DISCOVERY_CATEGORIES, localParts, openNow };
