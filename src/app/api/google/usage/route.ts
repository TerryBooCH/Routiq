import { z } from "zod";
import { body, route } from "@/lib/api";
import { BUCKET_IDS, saveSettings, getSettings, usageSummary } from "@/lib/google-budget";
import { googleConfigured, photosEnabled } from "@/lib/google";

export const GET = route(async () => ({
  configured: googleConfigured(), photosEnabled: photosEnabled(), ...(await usageSummary()),
  note: "Counted by Routiq before each call. Google's own console is authoritative — set matching quotas there too (see README).",
}));

const limit = z.object({ monthly: z.number().int().min(0).max(100000), daily: z.number().int().min(0).max(100000) }).partial();
// Limits are clamped server-side to 90% of Google's free monthly usage; they cannot be raised past that.
export const PATCH = route(async ({ req }) => {
  const i = await body(req, z.object({ enabled: z.boolean().optional(), limits: z.partialRecord(z.enum(BUCKET_IDS as [string, ...string[]]), limit).optional() }));
  const cur = await getSettings();
  await saveSettings({ enabled: i.enabled ?? cur.enabled, limits: { ...cur.limits, ...((i.limits ?? {}) as object) } as never });
  return usageSummary();
});
