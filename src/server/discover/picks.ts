/** What you kept, skipped, or found in a video you pasted (DiscoverPick). */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { CATEGORIES, type CityRef, type PickState, type SavedLink, type UserPick } from "@/lib/discover";

const httpUrl = (max: number) => z.string().max(max).refine((s) => /^https?:\/\//i.test(s), "Must be a web address");
const lat = z.number().min(-90).max(90), lng = z.number().min(-180).max(180);

export const citySchema = z.object({ key: z.string().min(3).max(160), name: z.string().trim().min(1).max(120), country: z.string().max(120), cc: z.string().max(4), lat, lng });
export const linkSchema = z.object({ url: z.union([z.literal(""), httpUrl(600)]), title: z.string().max(300), source: z.enum(["tiktok", "youtube", "instagram", "screenshot", "text"]) });
export const pickSchema = z.object({
  key: z.string().min(1).max(120), name: z.string().trim().min(1).max(120), category: z.enum(CATEGORIES), lat, lng,
  blurb: z.string().max(200).default(""), area: z.string().max(80).default(""),
  photo: z.object({ url: httpUrl(1000), page: httpUrl(1000) }).nullable().default(null),
  /** left out = keep whatever it was */
  state: z.enum(["keep", "skip", "none"]).optional(),
  link: linkSchema.optional(),
});
export type PickInput = z.infer<typeof pickSchema>;

const stored = z.object({ blurb: z.string().catch(""), area: z.string().catch(""), photo: z.object({ url: z.string(), page: z.string() }).nullable().catch(null), links: z.array(linkSchema).catch([]) });
type Row = { placeKey: string; name: string; category: string; state: string; lat: number; lng: number; data: unknown };
const view = (r: Row): UserPick => {
  const d = stored.parse(r.data && typeof r.data === "object" ? { blurb: "", area: "", photo: null, links: [], ...r.data } : { blurb: "", area: "", photo: null, links: [] });
  return { placeKey: r.placeKey, name: r.name, category: r.category as UserPick["category"], state: r.state as PickState, lat: r.lat, lng: r.lng, ...d };
};

export async function picksFor(userId: string, cityKey: string): Promise<UserPick[]> {
  return (await db.discoverPick.findMany({ where: { userId, cityKey }, orderBy: { createdAt: "asc" }, take: 500 })).map(view);
}

/** The same video is one link however often it's pasted. */
export function addLink(links: SavedLink[], link?: SavedLink): SavedLink[] {
  if (!link) return links;
  const same = (a: SavedLink) => (link.url ? a.url === link.url : a.source === link.source && a.title === link.title);
  return links.some(same) ? links : [...links, link].slice(-20);
}

export async function savePicks(userId: string, city: CityRef, items: PickInput[]): Promise<UserPick[]> {
  for (const i of items) {
    const id = { userId_cityKey_category_placeKey: { userId, cityKey: city.key, category: i.category, placeKey: i.key } };
    const was = await db.discoverPick.findUnique({ where: id });
    const data = { blurb: i.blurb, area: i.area, photo: i.photo, links: addLink(was ? view(was).links : [], i.link) } as unknown as Prisma.InputJsonValue;
    const common = { name: i.name, lat: i.lat, lng: i.lng, data, city: city as unknown as Prisma.InputJsonValue };
    await db.discoverPick.upsert({
      where: id,
      create: { userId, cityKey: city.key, category: i.category, placeKey: i.key, state: i.state ?? "none", ...common },
      update: { ...common, ...(i.state ? { state: i.state } : {}) },
    });
  }
  return picksFor(userId, city.key);
}

/** Cities you've kept places in, most recent first. */
export async function pickedCities(userId: string): Promise<{ city: CityRef; kept: number; names: string[] }[]> {
  const rows = await db.discoverPick.findMany({ where: { userId, state: "keep" }, orderBy: { updatedAt: "desc" }, take: 1000, select: { cityKey: true, city: true, name: true } });
  const out = new Map<string, { city: CityRef; kept: number; names: string[] }>();
  for (const r of rows) {
    const c = citySchema.safeParse(r.city);
    if (!c.success) continue;
    const x = out.get(r.cityKey) ?? { city: c.data, kept: 0, names: [] };
    x.kept++; if (x.names.length < 3) x.names.push(r.name);
    out.set(r.cityKey, x);
  }
  return [...out.values()].slice(0, 24);
}
