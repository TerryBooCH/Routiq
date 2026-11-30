import { haversineMeters, type LatLng } from "./geo";

export type Weights = {
  rating: number; volume: number; personal: number; distance: number; value: number; seasonal: number; opening: number;
};
export const DEFAULT_WEIGHTS: Weights = { rating: 25, volume: 20, personal: 15, distance: 15, value: 10, seasonal: 10, opening: 5 };

export const BAYES_PRIOR_MEAN = 4.2; // typical mean rating for listed venues; prior for shrinkage
export const BAYES_PRIOR_WEIGHT = 50; // "virtual reviews" pulling small samples toward the mean

export type RankInput = {
  rating?: number | null;
  reviewCount?: number | null;
  /** has a Wikipedia/Wikidata entry (OpenStreetMap data has no review counts; this is a rough "well known" signal) */
  notable?: boolean;
  priceLevel?: number | null; // 0..4
  location: LatLng;
  openNow?: boolean | null;
  types?: string[];
  userTags?: string[];
  statuses?: string[]; // personal statuses on this place
  personalRating?: number | null;
};
export type RankContext = {
  origin: LatLng;
  radiusMeters: number;
  now?: Date;
  /** category/type affinity built from the user's favourites & visits: type -> 0..1 */
  affinity?: Record<string, number>;
  budgetPreference?: number; // desired max price level 0..4 (default 4 = no preference)
};
export type Factor = {
  key: keyof Weights; label: string; weight: number; value: number | null; contribution: number; source: string; note?: string;
};
export type RankResult = { score: number; factors: Factor[]; excluded?: string };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function bayesianRating(rating: number, n: number, m = BAYES_PRIOR_WEIGHT, c = BAYES_PRIOR_MEAN) {
  return (n / (n + m)) * rating + (m / (n + m)) * c;
}

export function seasonOf(date: Date, lat: number): "winter" | "spring" | "summer" | "autumn" {
  const m = date.getUTCMonth();
  const north = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"] as const;
  const s = north[m];
  if (lat >= 0) return s;
  return ({ winter: "summer", summer: "winter", spring: "autumn", autumn: "spring" } as const)[s];
}

const SEASONAL_TYPES: Record<string, ("winter" | "spring" | "summer" | "autumn")[]> = {
  beach: ["summer"], water_park: ["summer"], swimming_pool: ["summer"], ski_resort: ["winter"], national_park: ["spring", "summer", "autumn"],
  hiking_area: ["spring", "summer", "autumn"], garden: ["spring", "summer"], botanical_garden: ["spring", "summer"], ice_cream_shop: ["summer"],
};
const SEASON_TAGS = ["winter", "summer", "spring", "autumn", "snow"] as const;

export function rankPlace(p: RankInput, ctx: RankContext, weights: Weights = DEFAULT_WEIGHTS): RankResult {
  if (p.statuses?.includes("REJECTED")) return { score: 0, factors: [], excluded: "rejected" };
  const f: Factor[] = [];
  const add = (key: keyof Weights, label: string, value: number | null, source: string, note?: string) =>
    f.push({ key, label, weight: weights[key], value, contribution: 0, source, note });

  // 1. rating quality (Bayesian-shrunk; 3.0★→0, 5.0★→1)
  if (p.rating != null && p.reviewCount != null && p.reviewCount > 0) {
    const adj = bayesianRating(p.rating, p.reviewCount);
    add("rating", "Rating quality", clamp01((adj - 3) / 2), "place-data", `${p.rating}★ over ${p.reviewCount} reviews → ${adj.toFixed(2)}★ after Bayesian adjustment`);
  } else add("rating", "Rating quality", null, "place-data", "unavailable");

  // 2. review volume (log-scaled, saturates at 10k reviews)
  if (p.reviewCount != null) add("volume", "Review volume / popularity", clamp01(Math.log10(p.reviewCount + 1) / 4), "place-data", `${p.reviewCount.toLocaleString()} reviews`);
  else if (p.notable != null) add("volume", "Well known", p.notable ? 0.8 : 0.2, "openstreetmap", p.notable ? "has a Wikipedia/Wikidata entry (proxy for notability — OSM has no review data)" : "no Wikipedia/Wikidata entry (not necessarily unpopular)");
  else add("volume", "Review volume / popularity", null, "place-data", "unavailable");

  // 3. personal relevance (from your own history only)
  {
    let v: number | null = null; let note = "no personal history yet";
    if (p.personalRating != null) { v = clamp01((p.personalRating - 1) / 4); note = `your rating ${p.personalRating}/5`; }
    else if (p.statuses?.includes("FAVOURITE")) { v = 1; note = "marked favourite"; }
    else if (ctx.affinity && p.types?.length) {
      const best = Math.max(0, ...p.types.map((t) => ctx.affinity![t] ?? 0));
      if (Object.keys(ctx.affinity).length) { v = best; note = best > 0 ? "matches categories you favour/visit" : "no overlap with your history"; }
    }
    if (v != null && p.statuses?.includes("VISITED") && p.personalRating == null) { v = Math.max(0, v - 0.2); note += " (already visited)"; }
    add("personal", "Personal relevance", v, "personal", note);
  }

  // 4. proximity (linear falloff to the search radius)
  const d = haversineMeters(ctx.origin, p.location);
  add("distance", "Proximity", clamp01(1 - d / Math.max(1, ctx.radiusMeters)), "computed", `${d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km"} away`);

  // 5. value for money
  if (p.priceLevel != null) {
    const pref = ctx.budgetPreference ?? 4;
    const base = 1 - p.priceLevel / 4;
    add("value", "Value for money", clamp01(p.priceLevel > pref ? base * 0.5 : base), "place-data", `price level ${p.priceLevel}/4`);
  } else add("value", "Value for money", null, "place-data", "unavailable");

  // 6. seasonal relevance (heuristic: place type/tags vs. current hemisphere-aware season)
  {
    const now = ctx.now ?? new Date();
    const season = seasonOf(now, p.location.lat);
    const tagSeasons = (p.userTags ?? []).map((t) => t.toLowerCase()).filter((t) => (SEASON_TAGS as readonly string[]).includes(t));
    let v: number | null = null; let note = "no seasonal signal";
    if (tagSeasons.length) {
      const hit = tagSeasons.includes(season) || (tagSeasons.includes("snow") && season === "winter");
      v = hit ? 1 : 0.3; note = `your tags: ${tagSeasons.join(", ")}; season now: ${season}`;
    } else {
      const seasons = (p.types ?? []).flatMap((t) => SEASONAL_TYPES[t] ?? []);
      if (seasons.length) { v = seasons.includes(season) ? 1 : 0.3; note = `place type heuristic; season now: ${season}`; }
    }
    add("seasonal", "Seasonal relevance", v, "heuristic", note);
  }

  // 7. opening-hour compatibility
  if (p.openNow != null) add("opening", "Opening-hour compatibility", p.openNow ? 1 : 0, "place-data", p.openNow ? "open now" : "closed now");
  else add("opening", "Opening-hour compatibility", null, "place-data", "hours unavailable");

  // Weighted mean over AVAILABLE factors only (weights renormalised) — missing metrics never count as zero.
  const avail = f.filter((x) => x.value != null && x.weight > 0);
  const total = avail.reduce((s, x) => s + x.weight, 0);
  let score = 0;
  for (const x of f) {
    if (x.value != null && total > 0) { x.contribution = (x.weight / total) * x.value * 100; score += x.contribution; }
  }
  return { score: Math.round(score * 10) / 10, factors: f };
}

export function buildAffinity(places: { types: string[]; statuses: string[]; categoryName?: string | null }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  let n = 0;
  for (const pl of places) {
    if (!pl.statuses.includes("FAVOURITE") && !pl.statuses.includes("VISITED")) continue;
    n++;
    const w = pl.statuses.includes("FAVOURITE") ? 2 : 1;
    for (const t of pl.types) counts[t] = (counts[t] ?? 0) + w;
  }
  if (!n) return {};
  const max = Math.max(...Object.values(counts), 1);
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / max]));
}
