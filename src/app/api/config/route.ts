import { route } from "@/lib/api";
import { env } from "@/lib/env";
import { aiConfigured, activeProvider } from "@/lib/ai/provider";

export const GET = route(async () => ({
  // Browser-restricted key only. The server key is never sent to clients.
  mapsKey: env.googleBrowserKey || null,
  mapId: env.mapId || null,
  googleServerConfigured: !!env.googleServerKey,
  ai: { configured: aiConfigured(), provider: activeProvider() },
}));
