// AI providers and models that can be chosen in Settings > AI (same list as Inno-Day-Byte-1).
// The first model of each provider is its default. Safe to import from client components.

export const AI_MODELS = {
  gemini: [
    { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite" },
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
  ],
  claude: [
    { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
    { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
    { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
  ],
} as const;

export const AI_PROVIDERS = [
  { id: "gemini", name: "Gemini" },
  { id: "claude", name: "Claude" },
] as const;

export type AiProvider = keyof typeof AI_MODELS;
export const DEFAULT_AI_MODELS: Record<AiProvider, string> = { gemini: AI_MODELS.gemini[0].id, claude: AI_MODELS.claude[0].id };
export const MAX_API_KEYS = 50;

export const isAiProvider = (p: unknown): p is AiProvider => p === "gemini" || p === "claude";
export const isAiModel = (p: AiProvider, m: unknown) => AI_MODELS[p].some((o) => o.id === m);
export const modelName = (p: AiProvider, m: string) => AI_MODELS[p].find((o) => o.id === m)?.name ?? m;

/** Shown instead of a saved key, so the full key never leaves the server. */
export const maskKey = (k: string) => (k.length > 8 ? `••••${k.slice(-4)}` : "••••");

/** What the Settings page gets: no full keys. */
export type AiSettingsView = {
  provider: AiProvider;
  models: Record<AiProvider, string>;
  /** "" = off. Used only while the chosen model is busy or none of its keys can be used. */
  backupModels: Record<AiProvider, string>;
  keys: Record<AiProvider, string[]>; // masked
  priorityKeys: Record<AiProvider, string>; // masked, "" when none
  priorityOn: boolean;
  /** keys set on the server (Render env vars), used when you haven't added any */
  serverKeys: Record<AiProvider, number>;
};

export type KeyCheck = { key: string; priority?: boolean; ok: boolean; kind: string; reason: string; ms: number; /** also works with web search (price lookups need it) */ web?: boolean; webReason?: string };
