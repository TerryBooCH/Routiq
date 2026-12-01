import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, checkKeys, aiAvailable, AiUnavailable } from "@/server/ai";
import { POOLS } from "@/server/ai/pool";
import { ProviderError, classifyClaude, classifyGemini } from "@/server/ai/providers";
import { parseAi } from "@/server/ai/settings";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const geminiOk = (text: string) => json(200, { candidates: [{ content: { parts: [{ text }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com/tickets", title: "Tickets" } }] } }] });
const keyOf = (init?: RequestInit) => (init?.headers as Record<string, string>)["x-goog-api-key"] ?? (init?.headers as Record<string, string>)["x-api-key"];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const p of Object.values(POOLS)) { p.rests.clear(); p.goneModels.clear(); p.busy.clear(); p.used.clear(); }
  delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY_1;
});

describe("AI settings", () => {
  it("defaults to Gemini 3.6 Flash and ignores unknown models", () => {
    const s = parseAi({ models: { gemini: "gemini-2.5-flash" }, backupModels: { gemini: "gemini-3.6-flash" } });
    expect(s.models.gemini).toBe("gemini-3.6-flash");
    expect(s.backupModels.gemini).toBe(""); // a backup equal to the chosen model is off
  });
  it("uses the server's keys (GEMINI_API_KEY, _1, ...) when you haven't added any", () => {
    expect(aiAvailable({})).toBe(false);
    process.env.GEMINI_API_KEY_1 = "server-key-1";
    expect(aiAvailable({})).toBe(true);
  });
  it("throws AiUnavailable without any key", async () => {
    await expect(ask({}, "hi")).rejects.toBeInstanceOf(AiUnavailable);
  });
});

describe("key rotation", () => {
  it("moves to the next key when one is out of daily quota, and rests it", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const k = keyOf(init); seen.push(k);
      if (k === "key-aaaa1111" && JSON.parse(String(init?.body)).tools) return json(429, { error: { code: 429, message: "Quota exceeded", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaMetric: "generate_content_free_tier_requests", quotaValue: "20", quotaDimensions: { model: "gemini-3.6-flash" } }] }] } });
      return geminiOk('{"found":true,"amount":12}');
    }));
    const r = await ask({ keys: { gemini: ["key-aaaa1111", "key-bbbb2222"] } }, "price?", { search: true });
    expect(r.text).toContain("12");
    expect(r.sources[0].url).toBe("https://example.com/tickets");
    expect(seen).toEqual(["key-aaaa1111", "key-bbbb2222"]);
    // the out-of-quota key now rests, so the next call goes straight to the working one
    seen.length = 0;
    await ask({ keys: { gemini: ["key-aaaa1111", "key-bbbb2222"] } }, "price?", { search: true });
    expect(seen).toEqual(["key-bbbb2222"]);
    // web search has its own quota: a plain call may still use the resting key
    seen.length = 0;
    await ask({ keys: { gemini: ["key-aaaa1111"] } }, "hi");
    expect(seen).toEqual(["key-aaaa1111"]);
  });

  it("tries the priority key first while it's on", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => { seen.push(keyOf(init)); return geminiOk("ok"); }));
    await ask({ keys: { gemini: ["key-normal-1"] }, priorityKeys: { gemini: "key-paid-9" }, priorityOn: true }, "x");
    expect(seen).toEqual(["key-paid-9"]);
  });

  it("switches to the backup model while the chosen one is busy", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const m = url.match(/models\/([^:]+):/)![1]; models.push(m);
      return m === "gemini-3.6-flash" ? json(503, { error: { code: 503, message: "The model is overloaded" } }) : geminiOk("ok");
    }));
    const r = await ask({ keys: { gemini: ["key-one-1111"] }, backupModels: { gemini: "gemini-3.8-flash" } }, "x");
    expect(r.model).toBe("gemini-3.8-flash");
    expect(models).toEqual(["gemini-3.6-flash", "gemini-3.8-flash"]);
  });

  it("uses the newest Flash model when the chosen one is retired (404)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/v1beta/models?")) return json(200, { models: [
        { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3.9-flash-lite", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3.6-flash", supportedGenerationMethods: ["generateContent"] },
      ] });
      if (url.includes("gemini-3.6-flash:")) return json(404, { error: { code: 404, message: "This model models/gemini-3.6-flash is no longer available to new users." } });
      return geminiOk("ok");
    }));
    const r = await ask({ keys: { gemini: ["key-one-1111"] } }, "x");
    expect(r.model).toBe("gemini-3.8-flash");
  });

  it("Claude: web search, pause_turn, citations", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.tools[0].type).toBe("web_search_20260318");
      n++;
      if (n === 1) return json(200, { stop_reason: "pause_turn", content: [{ type: "server_tool_use", id: "s1" }] });
      return json(200, { stop_reason: "end_turn", content: [{ type: "text", text: '{"found":true,"amount":5}', citations: [{ url: "https://museum.example/visit", title: "Visit" }] }] });
    }));
    const r = await ask({ provider: "claude", keys: { claude: ["sk-ant-test-1234"] } }, "x", { search: true });
    expect(n).toBe(2);
    expect(r.provider).toBe("claude");
    expect(r.sources).toEqual([{ url: "https://museum.example/visit", title: "Visit" }]);
  });

  it("check keys says which work and why the others don't", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      keyOf(init) === "bad-key-0000" ? json(400, { error: { code: 400, message: "API key not valid. Please pass a valid API key." } }) : geminiOk("OK")));
    const r = await checkKeys({ keys: { gemini: ["good-key-1111", "bad-key-0000"] } }, "gemini");
    expect(r.results.map((x) => [x.key, x.ok, x.kind])).toEqual([["••••1111", true, "ok"], ["••••0000", false, "invalid"]]);
  });
});

describe("error reasons", () => {
  it("explains Gemini limits in plain English", () => {
    const zero = classifyGemini(new ProviderError("gemini", 429, JSON.stringify({ error: { message: "x", details: [{ "@type": "QuotaFailure", violations: [{ quotaId: "FreeTier", quotaValue: "0", quotaDimensions: { model: "gemini-4-hydrogen" } }] }] } })));
    expect(zero.kind).toBe("quota");
    expect(zero.reason).toMatch(/no quota on gemini-4-hydrogen/);
    expect(classifyGemini(new ProviderError("gemini", 503, "{}")).kind).toBe("busy");
    expect(classifyClaude(new ProviderError("claude", 529, "{}")).kind).toBe("busy");
    expect(classifyClaude(new ProviderError("claude", 401, "{}")).kind).toBe("invalid");
  });
});
