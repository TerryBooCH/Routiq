import { route } from "@/lib/api";
import { googleConfigured, googleUsage } from "@/lib/google";
export const GET = route(async () => ({ configured: googleConfigured(), ...googleUsage(), note: "Counters are per server process since start. Check Google Cloud Console for authoritative billing." }));
