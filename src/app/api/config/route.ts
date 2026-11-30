import { route } from "@/lib/api";
import { aiConfigured, activeProvider } from "@/lib/ai/provider";
import { geoEnabled } from "@/lib/osm";

export const GET = route(async () => ({
  // No API keys are involved: places, search and routing use free OpenStreetMap services, the map uses OSM tiles.
  geoEnabled: geoEnabled(),
  ai: { configured: aiConfigured(), provider: activeProvider() },
}));
