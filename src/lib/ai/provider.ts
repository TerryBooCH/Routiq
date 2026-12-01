// Provider-independent LLM abstraction. Each adapter maps a neutral request to a vendor's HTTP API.
export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; args: Record<string, unknown>; /** Opaque provider data that must be echoed back (e.g. Gemini thoughtSignature). */ meta?: unknown };
export type ChatMsg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };
export type LlmRequest = { system: string; messages: ChatMsg[]; tools?: ToolSpec[]; maxTokens?: number; json?: boolean };
export type LlmResponse = { text: string; toolCalls: ToolCall[] };
export interface LlmProvider { id: string; model: string; chat(req: LlmRequest): Promise<LlmResponse> }

export class AiError extends Error { constructor(public code: "not_configured" | "upstream" | "rate_limit" | "auth", msg: string) { super(msg); } }

const DEFAULT_MODEL: Record<string, string> = { openai: "gpt-4o-mini", anthropic: "claude-sonnet-5-5", gemini: "gemini-2.5-flash", ollama: "llama3.1" };

export function activeProvider(): string | null {
  const p = (process.env.AI_PROVIDER || "").toLowerCase();
  return ["openai", "anthropic", "gemini", "ollama"].includes(p) ? p : null;
}
export function aiConfigured(): boolean {
  const p = activeProvider();
  if (!p) return false;
  if (p === "openai") return !!process.env.OPENAI_API_KEY;
  if (p === "anthropic") return !!process.env.ANTHROPIC_API_KEY;
  if (p === "gemini") return !!process.env.GEMINI_API_KEY;
  return !!(process.env.OLLAMA_BASE_URL || "http://localhost:11434");
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
      if (r.status === 401 || r.status === 403) throw new AiError("auth", `AI provider rejected the API key (${r.status}).`);
      if (r.status === 400) { const t = await r.text(); if (/API key not valid|API_KEY_INVALID|API key expired/i.test(t)) throw new AiError("auth", "AI provider rejected the API key (400)."); throw new AiError("upstream", `AI provider error 400: ${t.slice(0, 300)}`); }
      if (r.status === 429) { if (i < 2) { await new Promise((x) => setTimeout(x, 1500 * (i + 1))); continue; } throw new AiError("rate_limit", "AI provider rate limit reached."); }
      if (!r.ok) throw new AiError("upstream", `AI provider error ${r.status}: ${(await r.text()).slice(0, 300)}`);
      return await r.json();
    } catch (e) { last = e; if (e instanceof AiError) throw e; await new Promise((x) => setTimeout(x, 500 * (i + 1))); }
  }
  throw new AiError("upstream", `AI provider unreachable: ${last instanceof Error ? last.message : String(last)}`);
}

const parseJson = (s: unknown): Record<string, unknown> => { try { return typeof s === "string" ? JSON.parse(s || "{}") : (s as Record<string, unknown>) ?? {}; } catch { return {}; } };

function openai(model: string): LlmProvider {
  return {
    id: "openai", model,
    async chat(req) {
      const messages: any[] = [{ role: "system", content: req.system }];
      for (const m of req.messages) {
        if (m.role === "user") messages.push({ role: "user", content: m.content });
        else if (m.role === "assistant") messages.push({ role: "assistant", content: m.content || null, ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.args) } })) } : {}) });
        else messages.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
      }
      const j = await post(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`, { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, {
        model, messages, max_tokens: req.maxTokens ?? 2000,
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
        ...(req.json ? { response_format: { type: "json_object" } } : {}),
      });
      const msg = j.choices?.[0]?.message ?? {};
      return { text: msg.content ?? "", toolCalls: (msg.tool_calls ?? []).map((t: any) => ({ id: t.id, name: t.function.name, args: parseJson(t.function.arguments) })) };
    },
  };
}

function anthropic(model: string): LlmProvider {
  return {
    id: "anthropic", model,
    async chat(req) {
      const messages: any[] = [];
      for (const m of req.messages) {
        if (m.role === "user") messages.push({ role: "user", content: m.content });
        else if (m.role === "assistant") messages.push({ role: "assistant", content: [...(m.content ? [{ type: "text", text: m.content }] : []), ...(m.toolCalls ?? []).map((t) => ({ type: "tool_use", id: t.id, name: t.name, input: t.args }))] });
        else {
          const block = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content };
          const last = messages[messages.length - 1];
          if (last?.role === "user" && Array.isArray(last.content)) last.content.push(block); else messages.push({ role: "user", content: [block] });
        }
      }
      const j = await post("https://api.anthropic.com/v1/messages", { "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" }, {
        model, system: req.system, messages, max_tokens: req.maxTokens ?? 2000,
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
      });
      const blocks: any[] = j.content ?? [];
      return { text: blocks.filter((b) => b.type === "text").map((b) => b.text).join(""), toolCalls: blocks.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, args: b.input ?? {} })) };
    },
  };
}

function gemini(model: string): LlmProvider {
  return {
    id: "gemini", model,
    async chat(req) {
      const contents: any[] = [];
      const push = (role: "user" | "model", parts: any[]) => {
        if (!parts.length) return; // Gemini rejects turns with no parts
        const last = contents[contents.length - 1];
        // Consecutive same-role turns are merged: parallel functionResponses MUST share one user turn.
        if (last && last.role === role) last.parts.push(...parts); else contents.push({ role, parts });
      };
      for (const m of req.messages) {
        if (m.role === "user") push("user", [{ text: m.content }]);
        else if (m.role === "assistant") push("model", [...(m.content ? [{ text: m.content }] : []), ...(m.toolCalls ?? []).map((t) => ({ functionCall: { name: t.name, args: t.args }, ...(typeof t.meta === "string" ? { thoughtSignature: t.meta } : {}) }))]);
        else push("user", [{ functionResponse: { name: m.name, response: { result: m.content } } }]);
      }
      const hasTools = !!req.tools?.length;
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": process.env.GEMINI_API_KEY! }, {
        systemInstruction: { parts: [{ text: req.system }] }, contents,
        // JSON mode and function calling cannot be combined in one request.
        generationConfig: { maxOutputTokens: req.maxTokens ?? 2000, ...(req.json && !hasTools ? { responseMimeType: "application/json" } : {}) },
        // parametersJsonSchema accepts standard JSON Schema (zod output uses default/anyOf/exclusiveMinimum, which `parameters` rejects).
        ...(hasTools ? { tools: [{ functionDeclarations: req.tools!.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] } : {}),
      });
      const cand = j.candidates?.[0];
      if (!cand) throw new AiError("upstream", `Gemini returned no answer${j.promptFeedback?.blockReason ? ` (blocked: ${j.promptFeedback.blockReason})` : ""}.`);
      const parts: any[] = cand.content?.parts ?? [];
      const toolCalls = parts.filter((p) => p.functionCall).map((p, i) => ({ id: `g${Date.now()}_${i}`, name: p.functionCall.name, args: p.functionCall.args ?? {}, ...(p.thoughtSignature ? { meta: p.thoughtSignature } : {}) }));
      // "thought" parts are the model's reasoning summary, not the answer.
      const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
      if (!text && !toolCalls.length && cand.finishReason && cand.finishReason !== "STOP") throw new AiError("upstream", `Gemini stopped without an answer (${cand.finishReason}).`);
      return { text, toolCalls };
    },
  };
}

function ollama(model: string): LlmProvider {
  return {
    id: "ollama", model,
    async chat(req) {
      const messages: any[] = [{ role: "system", content: req.system }];
      for (const m of req.messages) {
        if (m.role === "user") messages.push({ role: "user", content: m.content });
        else if (m.role === "assistant") messages.push({ role: "assistant", content: m.content, ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((t) => ({ function: { name: t.name, arguments: t.args } })) } : {}) });
        else messages.push({ role: "tool", tool_name: m.name, content: m.content });
      }
      const base = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
      const j = await post(`${base}/api/chat`, {}, {
        model, messages, stream: false, ...(req.json ? { format: "json" } : {}),
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
      });
      const msg = j.message ?? {};
      return { text: msg.content ?? "", toolCalls: (msg.tool_calls ?? []).map((t: any, i: number) => ({ id: `o${Date.now()}_${i}`, name: t.function.name, args: parseJson(t.function.arguments) })) };
    },
  };
}

let override: LlmProvider | null = null;
/** Test hook: inject a deterministic provider. */
export function setProviderForTests(p: LlmProvider | null) { override = p; }

export function getProvider(): LlmProvider {
  if (override) return override;
  const id = activeProvider();
  if (!id || !aiConfigured()) throw new AiError("not_configured", "No AI provider configured. Set AI_PROVIDER and the matching API key in .env (see README).");
  const model = process.env.AI_MODEL || DEFAULT_MODEL[id];
  return { openai, anthropic, gemini, ollama }[id as "openai"](model);
}
