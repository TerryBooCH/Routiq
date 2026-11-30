import { z } from "zod";
import { body, route } from "@/lib/api";
import { acceptProposal, type Proposal } from "@/server/ai/itinerary";
import { db } from "@/lib/db";

const candidate = z.object({ key: z.string(), source: z.enum(["saved", "google"]), city: z.string(), name: z.string(), lat: z.number(), lng: z.number(), rating: z.number().nullish(), reviewCount: z.number().nullish(), score: z.number(), category: z.string(), visitMinutes: z.number(), priority: z.number(), savedPlaceId: z.string().optional(), input: z.any().optional(), visited: z.boolean().optional() });
const schema = z.object({
  name: z.string().min(1).max(160), startDate: z.string(), endDate: z.string(), mode: z.enum(["MAX_COVERAGE", "BALANCED"]), countryCode: z.string().length(2).nullable(), budget: z.number().optional(), currency: z.string().length(3).optional(),
  days: z.array(z.object({ dayNo: z.number(), date: z.string(), city: z.string(), stops: z.array(z.object({ key: z.string(), durationMin: z.number().int().min(5).max(1440), priority: z.number().int().min(1).max(5) }).passthrough()) }).passthrough()).min(1).max(30),
  candidates: z.array(candidate),
}).passthrough();

export const POST = route(async ({ req, user }) => {
  const p = await body(req, schema);
  // never trust client-supplied saved-place ids: re-verify ownership
  const ids = p.candidates.map((c) => c.savedPlaceId).filter(Boolean) as string[];
  const mine = new Set((await db.place.findMany({ where: { id: { in: ids }, userId: user.id }, select: { id: true } })).map((x) => x.id));
  const candidates = p.candidates.filter((c) => !c.savedPlaceId || mine.has(c.savedPlaceId));
  const trip = await acceptProposal(user.id, { ...(p as unknown as Proposal), candidates: candidates as never });
  return Response.json({ tripId: trip.id }, { status: 201 });
}, { limit: 20 });
