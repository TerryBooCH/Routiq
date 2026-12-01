import { z } from "zod";
import { body, route } from "@/lib/api";
import { knownEstimates } from "@/server/prices";

export const dynamic = "force-dynamic";

const input = z.object({
  items: z.array(z.object({ place: z.string().trim().max(300), city: z.string().trim().max(200).default(""), amount: z.number() })).max(400),
  currency: z.string().trim().max(8).default(""),
});

/** Which saved prices were AI estimates (prices added before estimates were marked). No AI calls. */
export const POST = route(async ({ req }) => {
  const { items, currency } = await body(req, input);
  return { estimate: await knownEstimates(items.map((i) => ({ ...i, currency }))) };
}, { limit: 30 });
