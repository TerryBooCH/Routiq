import { body, route, z } from "@/lib/api";
import { checkKeys } from "@/server/ai";
import { clearWebRefused } from "@/server/prices";

export const dynamic = "force-dynamic";

/** Try each key once with a tiny prompt and say which work and why the others don't. */
export const POST = route(async ({ user, req }) => {
  const { provider } = await body(req, z.object({ provider: z.enum(["gemini", "claude"]) }));
  const r = await checkKeys(user.ai, provider);
  // a key that can search again (e.g. billing turned on): stop skipping web search for price lookups
  if (r.results.some((x) => x.ok && x.web !== false)) clearWebRefused(user.ai);
  return r;
}, { limit: 10 });
