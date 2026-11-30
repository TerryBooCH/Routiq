import { z } from "zod";
import { db } from "@/lib/db";
import { getProvider } from "@/lib/ai/provider";
import { haversineMeters } from "@/lib/geo";
import { addDays, parseHM } from "@/lib/time";
import { computeSchedule, summarise, validateDay, type SchedStop, type DayCtx, type Issue } from "@/lib/schedule";
import { optimiseDay } from "@/lib/optimise";
import { geocode, googleConfigured, GoogleError } from "@/lib/google";
import { discover } from "../discover";
import { createPlace, type PlaceInput } from "../places";
import { addStop, createTrip } from "../trips";
import { HttpError } from "@/lib/api";

export const intentSchema = z.object({
  tripName: z.string().max(120).default("AI-planned trip"),
  days: z.number().int().min(1).max(30),
  cities: z.array(z.object({ name: z.string().min(1).max(80), days: z.number().int().min(1).max(30).optional(), optional: z.boolean().optional() })).min(1).max(8),
  country: z.string().max(80).optional(),
  interests: z.array(z.string().max(40)).max(10).default([]),
  mode: z.enum(["MAX_COVERAGE", "BALANCED"]).default("MAX_COVERAGE"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  budget: z.number().optional(), currency: z.string().length(3).optional(),
});
export type Intent = z.infer<typeof intentSchema>;

export type Candidate = {
  key: string; source: "saved" | "google"; city: string; name: string; lat: number; lng: number; rating?: number | null; reviewCount?: number | null; score: number;
  category: string; visitMinutes: number; priority: number; hours?: unknown; savedPlaceId?: string; input?: PlaceInput; visited?: boolean;
};

const ESTIMATE_MIN: [RegExp, number][] = [[/museum|gallery/, 100], [/park|garden|beach|hiking|national/, 90], [/temple|church|mosque|shrine|worship|landmark|monument|historical|castle|palace|fort/, 60], [/amusement|theme|zoo|aquarium/, 240], [/market|mall|shopping/, 75], [/restaurant|food|cafe|bakery/, 60]];
export const estimateVisitMin = (types: string[]) => { const s = types.join(" "); return ESTIMATE_MIN.find(([re]) => re.test(s))?.[1] ?? 60; };

export async function parseIntent(prompt: string): Promise<Intent> {
  const provider = getProvider();
  const res = await provider.chat({
    system: `Extract trip constraints from the user's request. Reply with ONLY JSON: {"tripName":string,"days":int,"cities":[{"name":string,"days"?:int,"optional"?:bool}],"country"?:string,"interests":string[],"mode":"MAX_COVERAGE"|"BALANCED","startDate"?:"YYYY-MM-DD","budget"?:number,"currency"?:"ISO4217"}. Default mode MAX_COVERAGE unless the user wants a relaxed pace. "possibly X" means optional:true. Do not invent a start date. Today is ${new Date().toISOString().slice(0, 10)}.`,
    messages: [{ role: "user", content: prompt }], json: true, maxTokens: 600,
  });
  const m = res.text.match(/\{[\s\S]*\}/);
  if (!m) throw new HttpError(502, "The AI did not return trip constraints. Try rephrasing.");
  return intentSchema.parse(JSON.parse(m[0]));
}

export async function gatherCandidates(userId: string, intent: Intent): Promise<{ candidates: Candidate[]; notes: string[] }> {
  const notes: string[] = []; const out: Candidate[] = [];
  for (const city of intent.cities) {
    let center: { lat: number; lng: number } | null = null; let cc: string | undefined;
    if (googleConfigured()) {
      try { const g = await geocode(`${city.name}${intent.country ? ", " + intent.country : ""}`); if (g) { center = g; cc = g.countryCode; } } catch (e) { notes.push(`Could not geocode ${city.name}: ${e instanceof GoogleError ? e.message : "lookup failed"}`); }
    }
    // user's saved places in that city (name match) or near the geocoded centre
    const saved = await db.place.findMany({ where: { userId, NOT: { statuses: { has: "REJECTED" } }, OR: [{ city: { name: { equals: city.name, mode: "insensitive" } } }, { address: { contains: city.name, mode: "insensitive" } }] }, include: { category: true }, take: 60 });
    for (const p of saved) out.push({ key: `s:${p.id}`, source: "saved", city: city.name, name: p.name, lat: p.lat, lng: p.lng, rating: p.gRating, reviewCount: p.gReviewCount, score: 50 + (p.statuses.includes("FAVOURITE") ? 20 : 0) + (p.statuses.includes("WANT_TO_VISIT") ? 10 : 0), category: p.category?.name ?? "Other", visitMinutes: p.visitMinutes, priority: p.priority, hours: p.gOpeningHours, savedPlaceId: p.id, visited: p.statuses.includes("VISITED") });
    if (center) {
      const r = await discover(userId, { lat: center.lat, lng: center.lng, radiusM: 15000, categories: ["landmarks", "historical", "museums", "parks", "markets", "local_food"], limit: 40 });
      if (r.error) notes.push(`${city.name}: ${r.error.message}`);
      for (const i of r.items) {
        if (out.some((c) => c.source === "saved" && c.savedPlaceId === i.saved?.id)) continue;
        out.push({ key: `g:${i.googlePlaceId}`, source: "google", city: city.name, name: i.name, lat: i.lat, lng: i.lng, rating: i.rating, reviewCount: i.reviewCount, score: i.score, category: i.primaryType ?? i.types[0] ?? "place", visitMinutes: estimateVisitMin(i.types), priority: i.score >= 70 ? 5 : i.score >= 55 ? 4 : 3, hours: undefined,
          input: { name: i.name, lat: i.lat, lng: i.lng, address: i.address, googlePlaceId: i.googlePlaceId, gRating: i.rating, gReviewCount: i.reviewCount, gPriceLevel: i.priceLevel, gTypes: i.types, countryCode: cc ?? null, city: city.name, origin: "GOOGLE" } });
      }
    }
  }
  if (!googleConfigured()) notes.push("Google Places is not configured, so only your saved places were considered.");
  return { candidates: out, notes };
}

export async function chooseWithLlm(intent: Intent, cands: Candidate[]): Promise<{ days: { city: string; keys: string[]; theme?: string }[] } | null> {
  try {
    const provider = getProvider();
    const list = cands.map((c) => ({ key: c.key, name: c.name, city: c.city, category: c.category, rating: c.rating ?? null, reviews: c.reviewCount ?? null, score: c.score, saved: c.source === "saved", alreadyVisited: !!c.visited }));
    const res = await provider.chat({
      system: `You assign candidate places to trip days. ONLY use keys from the candidate list; never invent places. Reply ONLY JSON: {"days":[{"city":string,"theme":string,"keys":[string]}]} with exactly ${intent.days} days. Group geographically (same city per day unless travelling between cities), prefer higher score and the user's saved places, avoid alreadyVisited places unless needed, and ${intent.mode === "MAX_COVERAGE" ? "pack 5-6 stops per day (maximum coverage, minimal waste)" : "use 3-4 stops per day (balanced)"}. Interests: ${intent.interests.join(", ") || "general sightseeing"}. Cities in order: ${intent.cities.map((c) => c.name + (c.days ? ` (${c.days}d)` : "") + (c.optional ? " [optional]" : "")).join(", ")}.`,
      messages: [{ role: "user", content: JSON.stringify(list).slice(0, 30000) }], json: true, maxTokens: 2500,
    });
    const m = res.text.match(/\{[\s\S]*\}/); if (!m) return null;
    const parsed = z.object({ days: z.array(z.object({ city: z.string(), theme: z.string().optional(), keys: z.array(z.string()) })) }).parse(JSON.parse(m[0]));
    const valid = new Set(cands.map((c) => c.key));
    const used = new Set<string>();
    return { days: parsed.days.slice(0, intent.days).map((d) => ({ ...d, keys: d.keys.filter((k) => valid.has(k) && !used.has(k) && used.add(k)) })) };
  } catch { return null; }
}

/** Deterministic fallback: allocate days per city, then k-means-ish geographic grouping of top-scored places. */
export function planDeterministic(intent: Intent, cands: Candidate[]): { city: string; keys: string[]; theme?: string }[] {
  const perDay = intent.mode === "MAX_COVERAGE" ? 5 : 3;
  const cities = intent.cities.filter((c) => cands.some((x) => x.city === c.name));
  if (!cities.length) return [];
  const explicit = cities.reduce((s, c) => s + (c.days ?? 0), 0);
  const free = cities.filter((c) => !c.days);
  const per = free.length ? Math.max(1, Math.floor(Math.max(0, intent.days - explicit) / free.length)) : 0;
  const alloc = cities.map((c) => ({ name: c.name, days: c.days ?? per }));
  let total = alloc.reduce((s, a) => s + a.days, 0);
  for (let i = 0; total < intent.days; i = (i + 1) % alloc.length, total++) alloc[i].days++;
  for (let i = alloc.length - 1; total > intent.days && i >= 0; i--) { while (alloc[i].days > 1 && total > intent.days) { alloc[i].days--; total--; } }
  const out: { city: string; keys: string[]; theme?: string }[] = [];
  for (const a of alloc) {
    const pool = cands.filter((c) => c.city === a.name && !c.visited).sort((x, y) => y.score - x.score).slice(0, a.days * perDay);
    if (!pool.length) { for (let d = 0; d < a.days; d++) out.push({ city: a.name, keys: [] }); continue; }
    // seed centroids by farthest-point on the top places, then assign
    const centroids = [pool[0]]; while (centroids.length < Math.min(a.days, pool.length)) {
      centroids.push(pool.reduce((best, p) => (Math.min(...centroids.map((c) => haversineMeters(p, c))) > Math.min(...centroids.map((c) => haversineMeters(best, c))) ? p : best), pool[0]));
    }
    const groups: Candidate[][] = centroids.map(() => []);
    for (const p of pool) { let bi = 0, bd = Infinity; centroids.forEach((c, i) => { const d = haversineMeters(p, c) + groups[i].length * 400; if (d < bd) { bd = d; bi = i; } }); groups[bi].push(p); }
    for (let d = 0; d < a.days; d++) out.push({ city: a.name, keys: (groups[d] ?? []).map((g) => g.key) });
  }
  return out;
}

export type Proposal = {
  name: string; startDate: string; endDate: string; mode: "MAX_COVERAGE" | "BALANCED"; countryCode: string | null; budget?: number; currency?: string;
  days: { dayNo: number; date: string; city: string; theme?: string; stops: { key: string; name: string; source: string; durationMin: number; priority: number; arriveMin: number; departMin: number; legMin: number; category: string }[]; issues: Issue[]; summary: ReturnType<typeof summarise> }[];
  candidates: Candidate[]; notes: string[]; usedLlmSelection: boolean;
};

export function buildProposal(intent: Intent, cands: Candidate[], plan: { city: string; keys: string[]; theme?: string }[], ctx: Omit<DayCtx, "dow" | "mode">, notes: string[], usedLlm: boolean): Proposal {
  const assumed = !intent.startDate;
  const start = intent.startDate ?? addDays(new Date().toISOString().slice(0, 10), 30);
  if (assumed) notes.push(`No start date was given; weekdays/opening hours are checked against an assumed start of ${start}. Change the dates after accepting.`);
  const byKey = new Map(cands.map((c) => [c.key, c]));
  const days: Proposal["days"] = [];
  plan.forEach((d, idx) => {
    const date = addDays(start, idx);
    const dctx: DayCtx = { ...ctx, mode: intent.mode, dow: new Date(date + "T12:00:00Z").getUTCDay() };
    const stops: SchedStop[] = d.keys.map((k) => byKey.get(k)!).filter(Boolean).map((c) => ({
      id: c.key, kind: "PLACE", place: { name: c.name, lat: c.lat, lng: c.lng, hours: c.hours as never }, arriveMin: null, durationMin: c.visitMinutes, travelMode: "WALK", confirmed: false, priority: c.priority,
    }));
    // choose a sensible travel mode per leg by distance (estimate; flagged in notes)
    stops.forEach((s, i) => { if (i && s.place && stops[i - 1].place) s.travelMode = haversineMeters(s.place, stops[i - 1].place!) > 2500 ? "TRANSIT" : "WALK"; });
    const opt = optimiseDay(stops, dctx);
    const order = opt.order.map((id) => stops.find((s) => s.id === id)!);
    const sched = computeSchedule(order, ctx.dayStartMin);
    const issues = validateDay(sched, dctx);
    days.push({
      dayNo: idx + 1, date, city: d.city, theme: d.theme,
      stops: sched.map((s) => ({ key: s.id, name: s.place!.name, source: byKey.get(s.id)!.source, durationMin: s.durationMin, priority: s.priority, arriveMin: s.arrive, departMin: s.depart, legMin: s.legMin, category: byKey.get(s.id)!.category })),
      issues, summary: summarise(sched),
    });
  });
  notes.push("Travel times are straight-line estimates until you accept the plan; real Google Routes times are fetched when the trip is created (if configured). Visit durations are estimates.");
  const cc = cands.find((c) => c.input?.countryCode)?.input?.countryCode ?? null;
  return { name: intent.tripName, startDate: start, endDate: addDays(start, Math.max(plan.length, 1) - 1), mode: intent.mode, countryCode: cc, budget: intent.budget, currency: intent.currency, days, candidates: cands.filter((c) => plan.some((p) => p.keys.includes(c.key))), notes, usedLlmSelection: usedLlm };
}

export async function generateProposal(userId: string, prompt: string): Promise<Proposal> {
  const intent = await parseIntent(prompt);
  const { candidates, notes } = await gatherCandidates(userId, intent);
  if (!candidates.length) throw new HttpError(422, "No candidate places found. Configure Google Places or save some places in those cities first.", { notes });
  const pref = await db.travelPreference.findUnique({ where: { userId } });
  const llmPlan = await chooseWithLlm(intent, candidates);
  let plan = llmPlan?.days.length === intent.days && llmPlan.days.some((d) => d.keys.length) ? llmPlan.days : null;
  if (!plan) { notes.push("The AI selection was unavailable or invalid, so a deterministic geographic plan was used."); plan = planDeterministic(intent, candidates); }
  return buildProposal(intent, candidates, plan, { dayStartMin: parseHM(pref?.dayStart ?? "08:00"), dayEndMin: parseHM(pref?.dayEnd ?? "21:00") }, notes, !!llmPlan);
}

/** Persist an accepted proposal: creates the trip, saves needed places (deduplicated) and adds stops. */
export async function acceptProposal(userId: string, p: Proposal) {
  const trip = await createTrip(userId, { name: p.name, countryCode: p.countryCode ?? undefined, startDate: p.startDate, endDate: p.endDate, mode: p.mode, budget: p.budget, currency: p.currency, cities: [...new Set(p.days.map((d) => d.city))] });
  const days = await db.tripDay.findMany({ where: { tripId: trip.id }, orderBy: { dayNo: "asc" } });
  const byKey = new Map(p.candidates.map((c) => [c.key, c]));
  for (const d of p.days) {
    const day = days.find((x) => x.dayNo === d.dayNo); if (!day) continue;
    for (const s of d.stops) {
      const c = byKey.get(s.key); if (!c) continue;
      let placeId = c.savedPlaceId;
      if (!placeId && c.input) {
        try { placeId = (await createPlace(userId, c.input, {})).place.id; }
        catch (e) { const dup = (e as HttpError).extra?.duplicates as { id: string }[] | undefined; if (dup?.[0]) placeId = dup[0].id; else throw e; }
      }
      if (placeId) await addStop(userId, trip.id, day.id, { placeId, durationMin: s.durationMin, priority: s.priority }, { offline: true }); // free estimates; refine with Google on request
    }
  }
  return trip;
}
