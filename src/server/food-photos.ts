/**
 * Photos for foods on a food list, from Wikipedia (free, no key). Each dish gets the lead image of its
 * Wikipedia article: by the article title the food list suggested, else by searching for the dish.
 * Images stay on Wikimedia (hot-linked); we keep the image URL and the article it came from (for credit).
 * Remembered in PriceCache: found 90 days, not found 14.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

const API = () => process.env.WIKIPEDIA_API || "https://en.wikipedia.org/w/api.php";
const UA = "Routiq/1.0 (personal trip planner; https://github.com/TerryBooCH/Routiq)";
const FOUND_DAYS = 90, MISSING_DAYS = 14;
const THUMB = 480;

export type Photo = { url: string; page: string };
export type PhotoQuery = { name: string; wiki?: string; city?: string };

export const normFood = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type WikiPage = { title: string; index?: number; missing?: boolean; fullurl?: string; thumbnail?: { source: string }; pageprops?: { disambiguation?: string } };

async function call(params: Record<string, string>): Promise<WikiPage[]> {
  const u = new URL(API());
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", origin: "*", redirects: "1", prop: "pageimages|info|pageprops", piprop: "thumbnail", pithumbsize: String(THUMB), inprop: "url", ppprop: "disambiguation", ...params })) u.searchParams.set(k, v);
  const r = await fetch(u.toString(), { headers: { "user-agent": UA, "api-user-agent": UA }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`wikipedia ${r.status}`);
  const j = await r.json() as { query?: { pages?: WikiPage[] } };
  return (j.query?.pages ?? []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

const usable = (p: WikiPage) => !p.missing && !(p.pageprops && "disambiguation" in p.pageprops) && !!p.thumbnail?.source && !/\.svg(\.png)?$/i.test(p.thumbnail.source);
const asPhoto = (p: WikiPage): Photo => ({ url: p.thumbnail!.source, page: p.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}` });

/**
 * Pick a search result whose title is about this dish: "Hitsumabushi" for hitsumabushi, not "Nagoya" for
 * "Nagoya-style hitsumabushi". The title must share a real word with the dish name.
 */
export function pickResult(pages: WikiPage[], name: string): WikiPage | null {
  const words = normFood(name).split(" ").filter((w) => w.length >= 3);
  for (const p of pages) {
    if (!usable(p)) continue;
    const t = normFood(p.title);
    if (t === normFood(name) || words.some((w) => t.split(" ").includes(w) || (w.length >= 5 && t.includes(w)))) return p;
  }
  return null;
}

/** The photo for one food, or null. */
export async function findPhoto(q: PhotoQuery): Promise<Photo | null> {
  if (q.wiki?.trim()) {
    const [p] = await call({ action: "query", titles: q.wiki.trim() });
    if (p && usable(p)) return asPhoto(p);
  }
  const [exact] = await call({ action: "query", titles: q.name.trim() });
  if (exact && usable(exact) && normFood(exact.title).includes(normFood(q.name).split(" ")[0] ?? "")) return asPhoto(exact);
  const found = await call({ action: "query", generator: "search", gsrsearch: `${q.name} food`, gsrlimit: "5", gsrnamespace: "0" });
  const p = pickResult(found, q.name);
  return p ? asPhoto(p) : null;
}

const key = (q: PhotoQuery) => ["foodphoto", "v1", normFood(q.wiki || q.name)].join("|");

/** Photos for many foods (cached); `pending` = couldn't ask Wikipedia this time, ask again later. */
export async function foodPhotos(qs: PhotoQuery[], deadlineMs = 25_000): Promise<{ photo: Photo | null; pending: boolean }[]> {
  const deadline = Date.now() + deadlineMs;
  const keys = qs.map(key);
  const out = new Map<string, Photo | null>();
  try {
    const rows = await db.priceCache.findMany({ where: { key: { in: [...new Set(keys)] } } }) as { key: string; found: boolean; data: unknown; updatedAt: Date }[];
    const now = Date.now();
    for (const r of rows) if ((now - r.updatedAt.getTime()) / 86_400_000 <= (r.found ? FOUND_DAYS : MISSING_DAYS)) out.set(r.key, r.found ? (r.data as Photo) : null);
  } catch (e) { log("warn", "food photo cache read failed", { err: String(e) }); }

  for (const [i, q] of qs.entries()) {
    if (out.has(keys[i])) continue;
    if (Date.now() > deadline) break;
    try {
      const p = await findPhoto(q);
      out.set(keys[i], p);
      const data = (p ?? {}) as unknown as Prisma.InputJsonValue;
      await db.priceCache.upsert({ where: { key: keys[i] }, create: { key: keys[i], found: !!p, data }, update: { found: !!p, data } }).catch(() => {});
    } catch (e) {
      log("warn", "food photo lookup failed", { name: q.name, err: String(e) }); // network trouble: not remembered
    }
  }
  return keys.map((k) => ({ photo: out.get(k) ?? null, pending: !out.has(k) }));
}
