/**
 * Gemini and Claude over plain HTTPS, with web search, and a plain-English reason for every failure
 * (same rules as Inno-Day-Byte-1's gemini_client.classify / explain).
 */
import type { AiProvider } from "@/lib/ai-models";
import { parseWait, secondsToDailyReset, type Classified } from "./pool";

export type Source = { title: string; url: string };
export type Answer = { text: string; sources: Source[] };

const TIMEOUT_MS = 60_000;
const MEDIA_TIMEOUT_MS = 120_000;

/** Pictures (base64) and, for Gemini only, a public YouTube video to watch. */
export type Media = { images?: { mime: string; data: string }[]; youtube?: string };
export type CallOpts = { search?: boolean; maxTokens?: number; media?: Media };

/** A failed HTTP call to a provider. */
export class ProviderError extends Error {
  constructor(public provider: AiProvider, public status: number, public body: string, public headers?: Headers) {
    super(`${provider} ${status}`);
  }
}

/* ------------------------------- Gemini ------------------------------- */

const GEMINI = () => process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com";

export async function geminiCall(key: string, model: string, prompt: string, opts: CallOpts = {}): Promise<Answer> {
  const res = await fetch(`${GEMINI()}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        ...(opts.media?.youtube ? [{ fileData: { fileUri: opts.media.youtube } }] : []),
        ...(opts.media?.images ?? []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })),
        { text: prompt },
      ] }],
      ...(opts.search ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: { temperature: 0, ...(opts.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}), ...(opts.media?.youtube ? { mediaResolution: "MEDIA_RESOLUTION_LOW" } : {}) },
    }),
    signal: AbortSignal.timeout(opts.media ? MEDIA_TIMEOUT_MS : TIMEOUT_MS),
  });
  if (!res.ok) throw new ProviderError("gemini", res.status, await res.text(), res.headers);
  const data = await res.json() as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[];
  };
  const c = data.candidates?.[0];
  return {
    text: (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""),
    sources: (c?.groundingMetadata?.groundingChunks ?? []).map((g) => ({ title: g.web?.title ?? "", url: g.web?.uri ?? "" })).filter((s) => /^https?:\/\//.test(s.url)),
  };
}

type QuotaViolation = { id: string; metric: string; limit: string; model: string };
function geminiViolations(body: string): QuotaViolation[] {
  try {
    const e = JSON.parse(body).error ?? {};
    const out: QuotaViolation[] = [];
    for (const d of e.details ?? []) {
      if (!String(d["@type"] ?? "").endsWith("QuotaFailure")) continue;
      for (const v of d.violations ?? []) out.push({ id: String(v.quotaId ?? ""), metric: String(v.quotaMetric ?? ""), limit: String(v.quotaValue ?? ""), model: String(v.quotaDimensions?.model ?? "") });
    }
    return out;
  } catch { return []; }
}
const errMessage = (body: string) => { try { const j = JSON.parse(body); return String(j.error?.message ?? j.message ?? body); } catch { return body; } };
const scope = (v: QuotaViolation) => {
  const b = `${v.id} ${v.metric}`.toLowerCase();
  return /perday|per_day/.test(b) ? "day" : /perminute|per_minute/.test(b) ? "minute" : "";
};

export function classifyGemini(e: unknown): Classified {
  if (!(e instanceof ProviderError)) return networkFailure(e, "Google");
  const msg = errMessage(e.body);
  const wait = parseWait(e.body);
  if (e.status === 429) {
    const vs = geminiViolations(e.body);
    const parts = vs.map((v) => {
      const on = v.model ? ` on ${v.model}` : "";
      const tier = /free/i.test(`${v.id} ${v.metric}`) ? " (free tier)" : "";
      if (v.limit === "0") return `this key's Google project has no quota${on}${tier} (limit 0): pick another model or turn on billing`;
      if (scope(v) === "day") return `daily limit of ${v.limit} requests${on}${tier} used up; resets at midnight Pacific`;
      if (scope(v) === "minute") return `per-minute limit of ${v.limit}${on}${tier} reached; free again in about a minute`;
      return `quota ${v.metric || v.id} (limit ${v.limit})${on} reached`;
    });
    const reason = `(429) ${parts.length ? [...new Set(parts)].join("; ") : msg}`;
    if (vs.some((v) => v.limit === "0")) return { kind: "quota", waitS: secondsToDailyReset(), reason };
    if (vs.some((v) => scope(v) === "day") || (!vs.length && /per ?day|daily/i.test(msg))) return { kind: "quota", waitS: secondsToDailyReset(), reason };
    return { kind: "rate", waitS: wait, reason };
  }
  if (e.status === 404 || (e.status === 400 && /model/i.test(msg) && /not (found|supported)|no longer available/i.test(msg))) {
    return { kind: "model", reason: `(${e.status}) this model isn't available to your key: ${msg.slice(0, 160)}` };
  }
  if ([408, 500, 502, 503, 504].includes(e.status)) return { kind: "busy", waitS: wait, reason: `(${e.status}) Google's server is busy, not a key problem` };
  if (e.status === 401 || e.status === 403 || (e.status === 400 && /api key|key not valid|api_key/i.test(msg))) return { kind: "invalid", reason: `(${e.status}) invalid or unauthorised key: ${msg.slice(0, 120)}` };
  return { kind: "fatal", reason: `(${e.status}) ${msg.slice(0, 200)}` };
}

/** Flash models this key can call, newest first (used when the chosen model has been retired). */
export async function geminiFlashModels(key: string): Promise<string[]> {
  try {
    const r = await fetch(`${GEMINI()}/v1beta/models?pageSize=200`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return [];
    const j = await r.json() as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    const ver = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
    return (j.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      .filter((n) => /flash/i.test(n) && !/lite|image|tts|audio|live|embedding|exp|preview/i.test(n))
      .sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  } catch { return []; }
}

/* ------------------------------- Claude ------------------------------- */

const ANTHROPIC = () => process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com";

type ClaudeBlock = { type: string; text?: string; citations?: { url?: string; title?: string }[]; content?: unknown };

export async function claudeCall(key: string, model: string, prompt: string, opts: CallOpts = {}): Promise<Answer> {
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{
    role: "user",
    content: opts.media?.images?.length ? [...opts.media.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } })), { type: "text", text: prompt }] : prompt,
  }];
  let last: ClaudeBlock[] = [];
  const all: ClaudeBlock[] = [];
  // a long search turn can come back as "pause_turn": send it back unchanged to let it finish
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${ANTHROPIC()}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model, max_tokens: opts.maxTokens ?? 2048, messages,
        ...(opts.search ? { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 4 }] } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS * 1.5),
    });
    if (!res.ok) throw new ProviderError("claude", res.status, await res.text(), res.headers);
    const data = await res.json() as { content?: ClaudeBlock[]; stop_reason?: string };
    last = data.content ?? [];
    all.push(...last);
    if (data.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: data.content });
  }
  const sources: Source[] = [];
  for (const b of all) {
    for (const c of b.citations ?? []) if (c.url) sources.push({ title: c.title ?? "", url: c.url });
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as { url?: string; title?: string }[]) if (r.url) sources.push({ title: r.title ?? "", url: r.url });
    }
  }
  return {
    text: last.filter((b) => b.type === "text").map((b) => b.text ?? "").join(""),
    sources: sources.filter((s, i, a) => /^https?:\/\//.test(s.url) && a.findIndex((x) => x.url === s.url) === i),
  };
}

export function classifyClaude(e: unknown): Classified {
  if (!(e instanceof ProviderError)) return networkFailure(e, "Anthropic");
  const msg = errMessage(e.body);
  const retryAfter = Number(e.headers?.get("retry-after")) || null;
  if (e.status === 429) return { kind: "rate", waitS: retryAfter ?? parseWait(e.body), reason: `(429) rate limited (requests or tokens per minute for this account)` };
  if (e.status === 529) return { kind: "busy", waitS: retryAfter, reason: "(529) Anthropic is overloaded, not a key problem" };
  if (e.status >= 500 || e.status === 408) return { kind: "busy", waitS: retryAfter, reason: `(${e.status}) Anthropic server error, not a key problem` };
  if (e.status === 401 || e.status === 403) return { kind: "invalid", reason: `(${e.status}) invalid or unauthorised key` };
  if (e.status === 400 && /credit|billing|quota/i.test(msg)) return { kind: "quota", waitS: 3600, reason: "(400) out of credit on this Anthropic account" };
  if (e.status === 404 || (e.status === 400 && /model/i.test(msg))) return { kind: "model", reason: `(${e.status}) this model isn't available: ${msg.slice(0, 160)}` };
  return { kind: "fatal", reason: `(${e.status}) ${msg.slice(0, 200)}` };
}

function networkFailure(e: unknown, who: string): Classified {
  const m = e instanceof Error ? e.message : String(e);
  if (/timeout|aborted/i.test(m) || (e instanceof Error && e.name === "TimeoutError")) return { kind: "busy", reason: `no answer from ${who} in time (timeout): slow or overloaded, not a key problem` };
  return { kind: "busy", reason: `no answer from ${who} (${m.slice(0, 80)}): server busy or network problem` };
}
