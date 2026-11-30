import { env } from "@/lib/env";

/** Calls the optional Python FastAPI service (OR-Tools with time windows). Returns null when not configured/reachable. */
export async function callAiServiceOptimise(payload: unknown): Promise<{ order: string[]; objective: number; engine: string } | null> {
  if (!env.aiServiceUrl) return null;
  const res = await fetch(`${env.aiServiceUrl}/optimise`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.aiServiceToken}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  return res.json();
}
