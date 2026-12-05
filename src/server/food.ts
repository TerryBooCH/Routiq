/**
 * Food lists:
 *   suggestFoods: the local / regional foods worth trying in a city, each with a one-line description.
 *                 One AI request per city, remembered for 30 days.
 *   findShops:    1–2 very popular shops for each food, grounded with Wikivoyage's restaurant listings.
 *                 One AI request per city; remembered for 14 days.
 */
import type { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { uid } from "@/lib/itinerary";
import { AllKeysFailed, ask } from "@/server/ai";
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

export type Food = { name: string; desc: string; wiki: string };

const FORMAT = `"name": the dish's usual name (local name; no explanation in brackets). "desc": one short sentence (under 90 characters) saying what it is and why it's worth trying here. "wiki": the exact title of the dish's English Wikipedia article if it has one, else "".`;

function parseFoods(text: string): Food[] {
  const m = text.match(/\[[\s\S]*\]/);
  let arr: unknown[] = [];
  try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
  return arr.flatMap((x) => {
    const o = (typeof x === "object" && x ? x : { name: x }) as { name?: unknown; desc?: unknown; wiki?: unknown };
    let name = String(o.name ?? "").trim(), desc = String(o.desc ?? "").trim();
    const wiki = String(o.wiki ?? "").trim().slice(0, 300);
    const br = /^(.+?)\s*\(([^)]+)\)$/.exec(name); // "X (Y)" anyway: split it
    if (br) { name = br[1].trim(); desc ||= br[2].trim(); }
    return name && name.length <= 120 ? [{ name, desc: desc.slice(0, 300), wiki }] : [];
  });
}

/**
 * What makes a food list:
 *   city: a big city you stay in. Only what's unique to it (its own specialities), not food found all over the country.
 *   town: a smaller place on the way (Hikone, Inuyama). Only food that's really from there and rarely found in the
 *         trip's big cities; often there's none, and then there's no list.
 */
export type FoodScope = { kind: "city" } | { kind: "town"; parent: string; bigCities: string[] };

export function foodPrompt(city: string, count: number, scope: FoodScope) {
  if (scope.kind === "town") {
    const big = scope.bigCities.filter((c) => norm(c) !== norm(city));
    return [
      `${city} is a smaller place on a trip whose main cities are ${big.join(", ") || scope.parent}. Name at most ${Math.min(count, 4)} foods, snacks, sweets or drinks that are truly from ${city} itself and that a visitor would rarely find in ${big.join(" or ") || scope.parent}.`,
      `Leave out anything you can easily get in ${big.join(" or ") || scope.parent} (including the wider prefecture's or region's specialities sold there) and anything found all over the country. If ${city} has nothing like that, reply with [].`,
      FORMAT,
      `Reply with ONLY a JSON array, no markdown: [{"name": "...", "desc": "...", "wiki": "..."}]`,
    ].join("\n");
  }
  return [
    `List up to ${count} foods, dishes, snacks, sweets and drinks that are unique to ${city}: ones that started there or that ${city} (or its prefecture / region) is famous for, and that are hard to find elsewhere in the country.`,
    `Leave out food found all over the country (e.g. in Japan: ramen, sushi, tempura, gyoza, udon, katsu, matcha sweets) unless it is ${city}'s own named style that is hard to get elsewhere. Fewer is fine: only the truly local ones, best known first.`,
    FORMAT,
    `Reply with ONLY a JSON array, no markdown: [{"name": "...", "desc": "...", "wiki": "..."}]`,
  ].join("\n");
}

/** Foods for `city`'s list (see FoodScope), leaving out ones already on the list or elsewhere on the trip (compared loosely). */
export async function suggestFoods(ai: unknown, city: string, existing: string[], count = 10, scope: FoodScope = { kind: "city" }): Promise<Food[]> {
  const key = ["food", "v3", scope.kind, norm(city), scope.kind === "town" ? norm(scope.bigCities.join(",")) : "", String(count)].join("|");
  let all = await cacheGet<Food[]>(key, 30);
  if (!all) {
    const a = await ask(ai, foodPrompt(city, count, scope), { otherModels: true, label: scope.kind === "town" ? "food list (town)" : "food list" });
    all = parseFoods(a.text).slice(0, scope.kind === "town" ? 4 : 20);
    // an empty answer for a town is an answer ("nothing special here"); for a big city it's a bad reply: ask again next time
    if (all.length || (scope.kind === "town" && /\[\s*\]/.test(a.text))) await cachePut(key, all);
  }
  const have = existing.map((e) => norm(e.replace(/\([^)]*\)/g, "")));
  return all.filter((f) => {
    const n = norm(f.name);
    return !have.some((h) => h && (h === n || h.includes(n) || n.includes(h)));
  });
}

/** Short descriptions for foods already on a list (one request; index-aligned, "" when unsure). */
export async function describeFoods(ai: unknown, city: string, names: string[]): Promise<string[]> {
  const a = await ask(ai, [
    `For each food or drink below (from a list of things to try in ${city}), write one short sentence (under 90 characters) saying what it is. If you don't know it, give an empty string.`,
    ...names.map((n, i) => `${i + 1}. ${n}`),
    `Reply with ONLY a JSON array of strings, one per food in the same order.`,
  ].join("\n"), { otherModels: true, label: "food descriptions" });
  const m = a.text.match(/\[[\s\S]*\]/);
  let arr: unknown[] = [];
  try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
  return names.map((_, i) => String((arr[i] as string | undefined) ?? "").trim().slice(0, 300));
}

/* ------------------------------- shops ------------------------------- */

export type ShopOut = {
  id: string; name: string; food: string; area: string; address: string; hours: string; price: string; note: string; url: string;
  geo: { lat: number; lng: number; q: string; approx: boolean } | null;
};

function shopPrompt(city: string, foods: string[], listings: Listing[]) {
  return [
    `For each food below, name 1 or 2 of the most popular, well-known places in ${city} to eat it: famous shops, long-running specialists, places locals and guidebooks recommend. Real places only; skip a food rather than guess.`,
    `Foods:`,
    ...foods.map((f, i) => `${i + 1}. ${f}`),
    listings.length ? `Restaurants listed on Wikivoyage for ${city} (use them when they are well known for one of the foods; copy the name exactly):\n${listings.slice(0, 60).map((l) => `- ${l.name}${l.address ? ` — ${l.address}` : ""}${l.content ? ` — ${l.content.slice(0, 140)}` : ""}`).join("\n")}` : "",
    `Reply with ONLY a JSON array, no markdown: [{"n": <food number>, "name": "shop name (branch)", "area": "neighbourhood or landmark", "address": "street address if known, else empty", "hours": "e.g. 11:00–21:00, closed Wed", "price": "typical spend per person in local currency", "note": "under 100 characters: what to order / queue tips"}]`,
  ].filter(Boolean).join("\n");
}

/** Popular shops for these foods in `city` (no map lookups: one AI request, plus Wikivoyage). */
export async function findShops(ai: unknown, city: string, foods: string[]): Promise<ShopOut[]> {
  const key = ["shops", "v2", norm(city), hash(foods.map(norm).sort().join("|"))].join("|");
  const hit = await cacheGet<ShopOut[]>(key, 14);
  if (hit) return hit.map((s) => ({ ...s, id: uid() }));

  const listings = await eatListings(city);
  const a = await ask(ai, shopPrompt(city, foods, listings), { otherModels: true, label: "food shops" });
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

  log("info", "food shops found", { city, foods: foods.length, shops: shops.length, fromWikivoyage: shops.filter((s) => s.url).length });
  if (shops.length) await cachePut(key, shops);
  return shops;
}
