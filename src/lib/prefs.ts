import { z } from "zod";
import { TRAVEL_MODES } from "./itinerary";

export const prefsSchema = z.object({
  timeFormat: z.enum(["12h", "24h"]).catch("12h").default("12h"),
  currency: z.string().max(6).catch("$").default("$"),
  defaultMode: z.enum(TRAVEL_MODES).catch("train").default("train"),
  theme: z.enum(["system", "light", "dark"]).catch("system").default("system"),
  showGaps: z.boolean().catch(true).default(true),
  /** Discover: how much Buzz counts in the order, 0 (only Famous) to 100 (only Buzz) */
  discoverBalance: z.number().int().min(0).max(100).catch(45).default(45),
});
export type Prefs = z.infer<typeof prefsSchema>;
export const parsePrefs = (raw: unknown): Prefs => prefsSchema.parse(raw && typeof raw === "object" ? raw : {});
