/** Discover's answers are remembered in PriceCache (shared by everyone on this Routiq), like the other lookups. */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export async function cacheGet<T>(key: string, days: number): Promise<{ data: T; at: Date } | null> {
  try {
    const r = await db.priceCache.findUnique({ where: { key } }) as { data: unknown; updatedAt: Date } | null;
    return r && (Date.now() - r.updatedAt.getTime()) / 86_400_000 <= days ? { data: r.data as T, at: r.updatedAt } : null;
  } catch { return null; }
}
export async function cachePut(key: string, data: unknown) {
  const d = data as Prisma.InputJsonValue;
  await db.priceCache.upsert({ where: { key }, create: { key, found: true, data: d }, update: { found: true, data: d } }).catch(() => {});
}
