import { body, route, z } from "@/lib/api";
import { checkKeys } from "@/server/ai";

export const dynamic = "force-dynamic";

/** Try each key once with a tiny prompt and say which work and why the others don't. */
export const POST = route(async ({ user, req }) => {
  const { provider } = await body(req, z.object({ provider: z.enum(["gemini", "claude"]) }));
  return checkKeys(user.ai, provider);
}, { limit: 10 });
