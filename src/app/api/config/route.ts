import { route } from "@/lib/api";
import { env } from "@/lib/env";
import { aiConfigured, activeProvider } from "@/lib/ai/provider";
import { getSettings } from "@/lib/google-budget";
import { photosEnabled } from "@/lib/google";

export const GET = route(async () => {
  const g = await getSettings();
  return {
    // Browser-restricted key only. The server key is never sent to clients. Withheld when Google is switched off.
    mapsKey: g.enabled ? env.googleBrowserKey || null : null,
    mapId: env.mapId || null,
    googleServerConfigured: !!env.googleServerKey && g.enabled,
    googleEnabled: g.enabled,
    photosEnabled: photosEnabled(),
    ai: { configured: aiConfigured(), provider: activeProvider() },
  };
});
