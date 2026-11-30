import { z } from "zod";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";
import { DEFAULT_WEIGHTS } from "@/lib/ranking";

export const GET = route(async ({ user }) => {
  const p = await db.travelPreference.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id } });
  return { name: user.name, email: user.email, homeCurrency: user.homeCurrency, weights: { ...DEFAULT_WEIGHTS, ...((p.weights as object) ?? {}) }, defaultWeights: DEFAULT_WEIGHTS, mode: p.mode, dayStart: p.dayStart, dayEnd: p.dayEnd, defaultRadiusKm: p.defaultRadiusKm, home: p.homeLat != null ? { lat: p.homeLat, lng: p.homeLng, label: p.homeLabel } : null, dashboard: p.dashboard ?? null,
    demoPresent: (await db.place.count({ where: { userId: user.id, origin: "DEMO" } })) > 0 };
});
const hm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);
export const PATCH = route(async ({ req, user }) => {
  const i = await body(req, z.object({
    name: z.string().trim().min(1).max(100).optional(), homeCurrency: z.string().length(3).transform((s) => s.toUpperCase()).optional(),
    weights: z.object({ rating: z.number().min(0).max(100), volume: z.number().min(0).max(100), personal: z.number().min(0).max(100), distance: z.number().min(0).max(100), value: z.number().min(0).max(100), seasonal: z.number().min(0).max(100), opening: z.number().min(0).max(100) }).refine((w) => Object.values(w).some((v) => v > 0), "At least one weight must be above zero").optional(),
    mode: z.enum(["MAX_COVERAGE", "BALANCED"]).optional(), dayStart: hm.optional(), dayEnd: hm.optional(), defaultRadiusKm: z.number().int().min(1).max(50).optional(),
    home: z.object({ lat: z.number(), lng: z.number(), label: z.string().max(200).optional() }).nullable().optional(), dashboard: z.record(z.string(), z.any()).optional(),
  }));
  if (i.name || i.homeCurrency) await db.user.update({ where: { id: user.id }, data: { ...(i.name && { name: i.name }), ...(i.homeCurrency && { homeCurrency: i.homeCurrency }) } });
  const data = { ...(i.weights && { weights: i.weights }), ...(i.mode && { mode: i.mode }), ...(i.dayStart && { dayStart: i.dayStart }), ...(i.dayEnd && { dayEnd: i.dayEnd }), ...(i.defaultRadiusKm && { defaultRadiusKm: i.defaultRadiusKm }),
    ...(i.home !== undefined && { homeLat: i.home?.lat ?? null, homeLng: i.home?.lng ?? null, homeLabel: i.home?.label ?? null }), ...(i.dashboard && { dashboard: i.dashboard }) };
  await db.travelPreference.upsert({ where: { userId: user.id }, update: data, create: { userId: user.id, ...data } });
  return { ok: true };
});
