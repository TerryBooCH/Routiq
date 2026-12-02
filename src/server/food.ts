/**
 * Food lists:
 *   suggestFoods: the local / regional foods worth trying in a city, written like the user's own lists
 *                 ("Hitsumabushi (eel rice)"). One AI request per city, remembered for 30 days.
 *   findShops:    1–2 very popular shops for each food, grounded with Wikivoyage's restaurant listings
 *                 (which often carry map positions), then located on the map. Remembered for 14 days.
 */
import type { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { uid } from "@/lib/itinerary";
import { AllKeysFailed, ask } from "@/server/ai";
import { geocode } from "@/server/geo";
import { parseArray } from "@/server/prices";
import { eatListings, matchScore, pageUrl, type Listing } from "@/server/wikivoyage";

const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

async function cacheGet<T>(key: string, days: number): Promise<T | null> {
  try {
    const r = await db.priceCache.findUnique({ where: { key } }) as { data: unknown; updatedAt: Date } | null;
    return r && (Date.now() - r.updatedAt.getTime()) / 86_400_000 <= days ? (r.data as T) : null;
  } catch { return null; }
}
async function cachePut(key: string, data: unknown) {
  const d = data as Prisma.InputJsonValue;
  await db.priceCache.upsert({ where: { key }, create: { key, found: true, data: d }, update: { found: true, data: d } }).catch(() => {});
}
export const failure = (e: unknown) => (e instanceof AllKeysFailed ? e.reasons.at(-1) ?? e.message : e instanceof Error ? e.message : String(e));

/* ------------------------------- foods ------------------------------- */

const STYLE = `Write each like "Hitsumabushi (eel rice)" or "Miso katsu": the local name, then a short English explanation in brackets when the name isn't self-explanatory.`;

/** Foods to try in `city`, leaving out ones already on the list (compared loosely). */
export async function suggestFoods(ai: unknown, city: string, existing: string[], count = 10): Promise<string[]> {
  const key = ["food", "v1", norm(city), String(count)].join("|");
  let all = await cacheGet<string[]>(key, 30);
  if (!all) {
    const a = await ask(ai, [
      `List the ${count} foods, dishes, snacks, sweets and drinks a visitor should try in ${city} — ones that ${city} (or its region) is known for, or that are hard to find elsewhere.`,
      `Only include a generic national dish if ${city} is especially famous for its own version. Best known first.`,
      STYLE,
      `Reply with ONLY a JSON array of strings, no markdown.`,
    ].join("\n"), { otherModels: true, label: "food list" });
    const m = a.text.match(/\[[\s\S]*\]/);
    let arr: unknown[] = [];
    try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
    all = arr.map((x) => String(typeof x === "object" && x ? (x as { name?: string }).name ?? "" : x).trim()).filter((x) => x && x.length <= 120).slice(0, 20);
    if (all.length) await cachePut(key, all);
  }
  const have = existing.map((e) => norm(e.replace(/\([^)]*\)/g, "")));
  return all.filter((f) => {
    const n = norm(f.replace(/\([^)]*\)/g, ""));
    return !have.some((h) => h && (h === n || h.includes(n) || n.includes(h)));
  });
}

/* ------------------------------- shops ------------------------------- */

export type ShopOut = {
  id: string; name: string; food: string; area: string; address: string; hours: string; price: string; note: string; url: string;
  geo: { lat: number; lng: number; q: string; approx: boolean } | null;
};

function shopPrompt(city: string, foods: string[], listings: Listing[], near: string[]) {
  return [
    `For each food below, name 1 or 2 of the most popular, well-known places in ${city} to eat it: famous shops, long-running specialists, places locals and guidebooks recommend. Real places only; skip a food rather than guess.`,
    near.length ? `When a famous shop has several branches, prefer the branch closest to these places the traveller is visiting: ${near.slice(0, 25).join("; ")}.` : "",
    `Foods:`,
    ...foods.map((f, i) => `${i + 1}. ${f}`),
    listings.length ? `Restaurants listed on Wikivoyage for ${city} (use them when they are well known for one of the foods; copy the name exactly):\n${listings.slice(0, 60).map((l) => `- ${l.name}${l.address ? ` — ${l.address}` : ""}${l.content ? ` — ${l.content.slice(0, 140)}` : ""}`).join("\n")}` : "",
    `Reply with ONLY a JSON array, no markdown: [{"n": <food number>, "name": "shop name (branch)", "area": "neighbourhood or landmark", "address": "street address if known, else empty", "hours": "e.g. 11:00–21:00, closed Wed", "price": "typical spend per person in local currency", "note": "under 100 characters: what to order / queue tips"}]`,
  ].filter(Boolean).join("\n");
}

/**
 * Popular shops for these foods in `city`. `near` = names of places the traveller visits there (to pick
 * nearby branches). Shops are located on the map (Wikivoyage position, else OpenStreetMap, else approx).
 */
export async function findShops(ai: unknown, city: string, foods: string[], near: string[]): Promise<ShopOut[]> {
  const key = ["shops", "v1", norm(city), hash(foods.map(norm).sort().join("|") + "#" + near.map(norm).sort().join("|"))].join("|");
  const hit = await cacheGet<ShopOut[]>(key, 14);
  if (hit) return hit.map((s) => ({ ...s, id: uid() }));

  const listings = await eatListings(city);
  const a = await ask(ai, shopPrompt(city, foods, listings, near), { otherModels: true, label: "food shops" });
  const rows = parseArray(a.text);
  const shops: ShopOut[] = [];
  for (const r of rows) {
    const food = foods[Number(r.n) - 1];
    const name = String(r.name ?? "").trim().slice(0, 200);
    if (!food || !name || shops.some((s) => norm(s.name) === norm(name))) continue;
    const l = listings.map((x) => ({ x, s: matchScore(name, x.name) })).filter((m) => m.s >= 0.8).sort((p, q) => q.s - p.s)[0]?.x;
    shops.push({
      id: uid(), name, food, area: String(r.area ?? "").slice(0, 200), address: String(r.address ?? l?.address ?? "").slice(0, 300),
      hours: String(r.hours ?? "").slice(0, 160), price: String(r.price ?? "").slice(0, 80), note: String(r.note ?? "").slice(0, 300),
      url: l ? pageUrl(l.page) : "",
      geo: l?.lat != null && l.lng != null ? { lat: l.lat, lng: l.lng, q: `${name}|${city}`.toLowerCase(), approx: false } : null,
    });
  }

  // locate the rest (OpenStreetMap; the AI for unknown ones). Out of time: the app locates them later.
  const todo = shops.filter((s) => !s.geo);
  if (todo.length) {
    const pts = await geocode(todo.map((s) => ({ q: [s.name, s.address || s.area].filter(Boolean).join(", "), city })), ai, { deadlineMs: 35_000 });
    todo.forEach((s, i) => { const p = pts[i]; if (p) s.geo = { lat: p.lat, lng: p.lng, q: `${s.name}|${city}`.toLowerCase(), approx: !!p.approx }; });
  }
  log("info", "food shops found", { city, foods: foods.length, shops: shops.length, fromWikivoyage: shops.filter((s) => s.url).length, located: shops.filter((s) => s.geo).length });
  if (shops.length) await cachePut(key, shops);
  return shops;
}
