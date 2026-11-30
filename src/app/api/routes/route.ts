import { z } from "zod";
import { body, route } from "@/lib/api";
import { pointSchema, modeEnum } from "@/server/google-routes";
import { legFor } from "@/server/trips";

// Ad-hoc route between two points (powers the AI calculate_route tool and the map "compare modes" panel).
export const POST = route(async ({ req }) => {
  const i = await body(req, z.object({ from: pointSchema, to: pointSchema, modes: z.array(modeEnum).min(1).max(4).default(["WALK", "TRANSIT", "DRIVE", "BICYCLE"]) }));
  const results = await Promise.all(i.modes.map(async (mode) => ({ mode, ...(await legFor(i.from, i.to, mode)) })));
  return { results };
}, { limit: 120 });
