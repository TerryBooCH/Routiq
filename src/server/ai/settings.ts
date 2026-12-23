/**
 * AI settings (Settings > AI), stored per user in User.ai (never sent to the browser in full):
 *   provider        "gemini" | "claude"
 *   models          chosen model per provider
 *   backupModels    "" = off; used only while the chosen model is busy, retired, or none of its keys work
 *   keys            your own API keys per provider (any number). None: the server's keys are used
 *                   (GEMINI_API_KEY, GEMINI_API_KEY_1, ... / ANTHROPIC_API_KEY, ANTHROPIC_API_KEY_1, ...)
 *   sources         Discover's keys (Settings > Discover): youtube = YouTube Data API, tavily = web search for travel guides.
 *                   None: the server's YOUTUBE_API_KEY / TAVILY_API_KEY
 *   priorityKeys    one key per provider (e.g. a paid key); while priorityOn, every call tries it first
 */
import { z } from "zod";
import { AI_MODELS, DEFAULT_AI_MODELS, MAX_API_KEYS, isAiModel, maskKey, type AiProvider, type AiSettingsView } from "@/lib/ai-models";

const keyList = z.array(z.string()).catch([]).default([]);
const stored = z.object({
  provider: z.enum(["gemini", "claude"]).catch("gemini").default("gemini"),
  models: z.object({ gemini: z.string().catch(""), claude: z.string().catch("") }).partial().catch({}).default({}),
  backupModels: z.object({ gemini: z.string().catch(""), claude: z.string().catch("") }).partial().catch({}).default({}),
  keys: z.object({ gemini: keyList, claude: keyList }).partial().catch({}).default({}),
  priorityKeys: z.object({ gemini: z.string().catch(""), claude: z.string().catch("") }).partial().catch({}).default({}),
  priorityOn: z.boolean().catch(false).default(false),
  sources: z.object({ youtube: z.string().catch(""), tavily: z.string().catch("") }).partial().catch({}).default({}),
});
export type StoredAi = z.infer<typeof stored>;

export type AiSettings = {
  provider: AiProvider;
  models: Record<AiProvider, string>;
  backupModels: Record<AiProvider, string>;
  keys: Record<AiProvider, string[]>;
  priorityKeys: Record<AiProvider, string>;
  priorityOn: boolean;
  sources: SourceKeys;
};
export type SourceKeys = { youtube: string; tavily: string };

export const uniqueKeys = (keys: unknown[]) => [...new Set(keys.map((k) => String(k ?? "").trim()).filter(Boolean))].slice(0, MAX_API_KEYS);

export function parseAi(raw: unknown): AiSettings {
  const s = stored.parse(raw && typeof raw === "object" ? raw : {});
  const model = (p: AiProvider) => (isAiModel(p, s.models[p]) ? s.models[p]! : DEFAULT_AI_MODELS[p]);
  const backup = (p: AiProvider) => (isAiModel(p, s.backupModels[p]) && s.backupModels[p] !== model(p) ? s.backupModels[p]! : "");
  return {
    provider: s.provider,
    models: { gemini: model("gemini"), claude: model("claude") },
    backupModels: { gemini: backup("gemini"), claude: backup("claude") },
    keys: { gemini: uniqueKeys(s.keys.gemini ?? []), claude: uniqueKeys(s.keys.claude ?? []) },
    priorityKeys: { gemini: (s.priorityKeys.gemini ?? "").trim(), claude: (s.priorityKeys.claude ?? "").trim() },
    priorityOn: s.priorityOn,
    sources: { youtube: (s.sources.youtube ?? "").trim(), tavily: (s.sources.tavily ?? "").trim() },
  };
}

/** Discover's keys: yours, else the server's ("" = none). */
export function sourceKeys(raw: unknown): SourceKeys {
  const s = parseAi(raw).sources;
  return { youtube: s.youtube || (process.env.YOUTUBE_API_KEY ?? "").trim(), tavily: s.tavily || (process.env.TAVILY_API_KEY ?? "").trim() };
}

/** Keys from the server's environment: NAME plus NAME_1, NAME_2, ... in that order. */
export function envKeys(provider: AiProvider): string[] {
  const name = provider === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY";
  const numbered = Object.entries(process.env)
    .map(([k, v]) => [k.match(new RegExp(`^${name}_(\\d+)$`))?.[1], v] as const)
    .filter((x): x is readonly [string, string] => !!x[0] && !!x[1])
    .sort((a, b) => Number(a[0]) - Number(b[0])).map(([, v]) => v);
  return uniqueKeys([process.env[name] ?? "", ...numbered]);
}

/** Keys a call to `provider` uses: yours (Settings), else the server's. */
export const keysFor = (s: AiSettings, p: AiProvider) => (s.keys[p].length ? s.keys[p] : envKeys(p));
export const priorityFor = (s: AiSettings, p: AiProvider) => (s.priorityOn && s.priorityKeys[p] ? [s.priorityKeys[p]] : []);

/** The provider calls go to: the chosen one, or the other one if only it has keys. */
export function activeProvider(s: AiSettings): AiProvider | null {
  const has = (p: AiProvider) => keysFor(s, p).length > 0 || priorityFor(s, p).length > 0;
  if (has(s.provider)) return s.provider;
  const other: AiProvider = s.provider === "gemini" ? "claude" : "gemini";
  return has(other) ? other : null;
}

export function viewAi(s: AiSettings): AiSettingsView {
  return {
    provider: s.provider, models: s.models, backupModels: s.backupModels, priorityOn: s.priorityOn,
    keys: { gemini: s.keys.gemini.map(maskKey), claude: s.keys.claude.map(maskKey) },
    priorityKeys: { gemini: s.priorityKeys.gemini ? maskKey(s.priorityKeys.gemini) : "", claude: s.priorityKeys.claude ? maskKey(s.priorityKeys.claude) : "" },
    serverKeys: { gemini: envKeys("gemini").length, claude: envKeys("claude").length },
  };
}

export const ALL_MODELS = AI_MODELS;
