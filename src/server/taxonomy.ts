import { db } from "@/lib/db";

export const DEFAULT_CATEGORIES: [string, string][] = [
  ["Food", "#c2410c"], ["Attraction", "#7c3aed"], ["Nature", "#15803d"], ["Shopping", "#db2777"], ["Accommodation", "#0369a1"],
  ["Transport", "#475569"], ["Activity", "#ca8a04"], ["Historical Site", "#92400e"], ["Photography", "#0f766e"], ["Other", "#64748b"],
];
export const SUGGESTED_TAGS = ["Must Visit", "Hidden Gem", "Instagram Worthy", "TikTok Popular", "Cheap", "Expensive", "Scenic", "Snow", "Winter",
  "Hiking", "Family Friendly", "Local Favourite", "Nightlife", "Cultural", "Historical"];

export async function ensureDefaultCategories(userId: string) {
  await db.placeCategory.createMany({ data: DEFAULT_CATEGORIES.map(([name, color]) => ({ userId, name, color })), skipDuplicates: true });
}

export async function tagIds(userId: string, names: string[]): Promise<string[]> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean).map((n) => n.slice(0, 40)))];
  const ids: string[] = [];
  for (const name of clean) {
    const t = await db.tag.upsert({ where: { userId_name: { userId, name } }, update: {}, create: { userId, name } });
    ids.push(t.id);
  }
  return ids;
}

export async function categoryIdByName(userId: string, name: string, color?: string) {
  const c = await db.placeCategory.upsert({ where: { userId_name: { userId, name: name.trim() } }, update: {}, create: { userId, name: name.trim(), color: color ?? "#64748b" } });
  return c.id;
}

/** Map Google place types to one of the default categories. */
export function categoryFromGoogleTypes(types: string[]): string {
  const has = (...k: string[]) => types.some((t) => k.includes(t));
  if (has("restaurant", "cafe", "bakery", "bar", "meal_takeaway", "food", "coffee_shop", "ice_cream_shop", "night_club")) return "Food";
  if (has("lodging", "hotel", "hostel", "resort_hotel", "guest_house")) return "Accommodation";
  if (has("park", "national_park", "beach", "hiking_area", "campground", "garden", "zoo", "aquarium", "natural_feature")) return "Nature";
  if (has("shopping_mall", "store", "market", "department_store", "supermarket")) return "Shopping";
  if (has("train_station", "subway_station", "airport", "bus_station", "transit_station")) return "Transport";
  if (has("amusement_park", "tourist_attraction_activity", "stadium", "movie_theater", "bowling_alley", "spa")) return "Activity";
  if (has("museum", "church", "hindu_temple", "buddhist_temple", "mosque", "synagogue", "place_of_worship", "historical_landmark", "monument", "castle")) return "Historical Site";
  if (has("tourist_attraction", "art_gallery", "landmark")) return "Attraction";
  return "Other";
}

export async function upsertCountryCity(userId: string, countryCode?: string | null, countryName?: string | null, cityName?: string | null, tz?: string | null) {
  if (!countryCode && !countryName) return { countryId: null as string | null, cityId: null as string | null };
  const code = (countryCode ?? countryName!.slice(0, 2)).toUpperCase();
  let name = countryName;
  if (!name) { try { name = new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { name = code; } }
  const country = await db.country.upsert({ where: { userId_code: { userId, code } }, update: {}, create: { userId, code, name } });
  let cityId: string | null = null;
  if (cityName) {
    const city = await db.city.upsert({
      where: { countryId_name: { countryId: country.id, name: cityName } },
      update: tz ? { timezone: tz } : {}, create: { userId, countryId: country.id, name: cityName, timezone: tz ?? null },
    });
    cityId = city.id;
  }
  return { countryId: country.id, cityId };
}
