import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { generateProposal } from "@/server/ai/itinerary";
import { AiError } from "@/lib/ai/provider";

// Natural-language trip → validated PROPOSAL (nothing is saved until /accept).
export const POST = route(async ({ req, user }) => {
  const { prompt } = await body(req, z.object({ prompt: z.string().trim().min(10).max(3000) }));
  try { return await generateProposal(user.id, prompt); }
  catch (e) { if (e instanceof AiError) throw new HttpError(e.code === "not_configured" ? 503 : 502, e.message, { code: e.code }); throw e; }
}, { limit: 20 });
