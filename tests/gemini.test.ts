import { describe, it, expect, vi } from "vitest";
import { getProvider } from "../src/lib/ai/provider";
const req = { system: "s", messages: [{ role: "user" as const, content: "hi" }], tools: [{ name: "t", description: "d", parameters: { type: "object", properties: {} } }] };
const setup = () => { process.env.AI_PROVIDER = "gemini"; process.env.GEMINI_API_KEY = "k"; process.env.AI_MODEL = "m1"; };
describe("gemini", () => {
  it("parses", async () => { setup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "x", thought: true }, { text: "hi" }, { functionCall: { name: "t", args: { a: 1 } }, thoughtSignature: "sig" }] } }] }), { status: 200 })));
    const o = await getProvider().chat(req); expect(o.text).toBe("hi"); expect(o.toolCalls[0].meta).toBe("sig"); });
  it("merges", async () => { setup();
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "done" }] } }] }), { status: 200 })); vi.stubGlobal("fetch", f);
    await getProvider().chat({ system: "s", messages: [{ role: "user", content: "go" }, { role: "assistant", content: "", toolCalls: [{ id: "a", name: "t1", args: {}, meta: "S" }, { id: "b", name: "t2", args: {} }] }, { role: "tool", toolCallId: "a", name: "t1", content: "1" }, { role: "tool", toolCallId: "b", name: "t2", content: "2" }] });
    const c = JSON.parse((f.mock.calls[0] as any)[1].body).contents;
    expect(c.map((x: any) => x.role)).toEqual(["user", "model", "user"]); expect(c[1].parts[0].thoughtSignature).toBe("S"); expect(c[2].parts).toHaveLength(2); });
  it("errors", async () => { setup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 })));
    await expect(getProvider().chat(req)).rejects.toThrow(/blocked: SAFETY/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("API key not valid. Please pass a valid API key.", { status: 400 })));
    await expect(getProvider().chat(req)).rejects.toMatchObject({ code: "auth" }); });
});
