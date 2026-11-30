import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { AiError, getProvider } from "@/lib/ai/provider";

// Optional AI-written orientation for a destination. Always labelled unverified in the UI.
const out = z.object({
  summary: z.string().max(1500), budget: z.string().max(800), transport: z.string().max(800), seasons: z.string().max(800), dayTrips: z.array(z.string().max(120)).max(8),
  scores: z.object({ scenery: z.number().min(1).max(5), culture: z.number().min(1).max(5), photography: z.number().min(1).max(5), accessibility: z.number().min(1).max(5) }),
});
export const POST = route(async ({ req }) => {
  const { name } = await body(req, z.object({ name: z.string().trim().min(2).max(100) }));
  try {
    const r = await getProvider().chat({
      system: `You write brief destination orientation notes for a travel planner. Reply ONLY with JSON: {"summary":string,"budget":string,"transport":string,"seasons":string,"dayTrips":string[],"scores":{"scenery":1-5,"culture":1-5,"photography":1-5,"accessibility":1-5}}. These are your general-knowledge ESTIMATES: be cautious, avoid specific prices, opening hours and exact figures, say "typically"/"roughly", and keep each text under 80 words.`,
      messages: [{ role: "user", content: `Destination: ${name}` }], json: true, maxTokens: 900,
    });
    const m = r.text.match(/\{[\s\S]*\}/); if (!m) throw new HttpError(502, "The AI did not return a usable brief.");
    return { ...out.parse(JSON.parse(m[0])), disclaimer: "AI-generated from general knowledge. Not verified; scores are subjective estimates, not measurements." };
  } catch (e) { if (e instanceof AiError) throw new HttpError(e.code === "not_configured" ? 503 : 502, e.message); throw e; }
}, { limit: 20 });
