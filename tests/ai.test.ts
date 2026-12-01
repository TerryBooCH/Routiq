import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { newUser, type Client } from "./helpers";
import { getProvider, setProviderForTests, type LlmProvider, type LlmRequest, AiError } from "@/lib/ai/provider";
import { runAgent } from "@/server/ai/agent";
import { executePending, runTool, toolSpecs } from "@/server/ai/tools";
import { acceptProposal, generateProposal } from "@/server/ai/itinerary";
import { db } from "@/lib/db";

// NOTE: a scripted provider stands in for a real LLM here. These tests verify Routiq's tool wiring, validation,
// confirmation flow and deterministic scheduling — NOT the quality of any real model's output.
let u: { c: Client; id: string };
beforeAll(async () => {
  u = await newUser("ai");
  const mk = (name: string, lat: number, lng: number, city: string, extra: object = {}) => u.c.post("/api/places", { name, lat, lng, city, countryCode: "IN", force: true, ...extra });
  await mk("Red Fort", 28.6562, 77.241, "Delhi", { tags: ["Historical"], statuses: ["WANT_TO_VISIT"] });
  await mk("Humayun's Tomb", 28.5933, 77.2507, "Delhi", { statuses: ["FAVOURITE"] });
  await mk("Taj Mahal", 27.1751, 78.0421, "Agra", { priority: 5, visitMinutes: 180 });
  await mk("Agra Fort", 27.1795, 78.0211, "Agra");
  await mk("Amber Fort", 26.9855, 75.8513, "Jaipur", { priority: 5 });
  await mk("Hawa Mahal", 26.9239, 75.8267, "Jaipur");
  await mk("Visited Spot", 28.6, 77.2, "Delhi", { statuses: ["VISITED"] });
});
afterEach(() => setProviderForTests(null));

const scripted = (steps: ((req: LlmRequest) => { text?: string; toolCalls?: { id: string; name: string; args: any }[] })[]): LlmProvider & { calls: LlmRequest[] } => {
  let i = 0; const calls: LlmRequest[] = [];
  return { id: "mock", model: "scripted", calls, async chat(req) { calls.push(req); const r = steps[Math.min(i++, steps.length - 1)](req); return { text: r.text ?? "", toolCalls: r.toolCalls ?? [] }; } };
};

describe("15. AI can retrieve saved locations (tool loop)", () => {
  it("calls get_saved_places, feeds the result back, and returns the final answer", async () => {
    const p = scripted([
      () => ({ toolCalls: [{ id: "t1", name: "get_saved_places", args: { country: "IN", limit: 10 } }] }),
      (req) => { const toolMsg = req.messages.find((m) => m.role === "tool") as any; const names = JSON.parse(toolMsg.content).places.map((x: any) => x.name); return { text: `You saved: ${names.sort().join(", ")}` }; },
    ]);
    setProviderForTests(p);
    const r = await runAgent(u.id, [], "Show all places I saved in India", { userId: u.id });
    expect(r.trace).toEqual([{ tool: "get_saved_places", ok: true, note: undefined }]);
    expect(r.text).toContain("Taj Mahal"); expect(r.text).toContain("Red Fort");
    expect(p.calls[0].tools!.map((t) => t.name)).toEqual(expect.arrayContaining(["search_places", "get_place_details", "get_nearby_places", "get_saved_places", "get_visited_places", "get_trip_details", "get_itinerary", "calculate_route", "optimise_itinerary", "check_opening_hours", "compare_places", "create_trip", "add_itinerary_stop", "update_place_status", "search_personal_journal"]));
    expect(p.calls[0].system).toMatch(/NEVER invent ratings/);
  });
  it("only exposes the signed-in user's data to tools", async () => {
    const other = await newUser("ai-other");
    const r = await runTool("get_saved_places", {}, { userId: other.id });
    expect((r.data as any).count).toBe(0);
  });
  it("get_visited_places lists countries from the user's own visits", async () => {
    const place = await db.place.findFirst({ where: { userId: u.id, name: "Red Fort" } });
    await u.c.post(`/api/places/${place!.id}/visits`, { visitedAt: "2026-01-02", rating: 4, experience: "Hot but worth it" });
    const r = await runTool("get_visited_places", {}, { userId: u.id });
    expect((r.data as any).countriesVisited).toContain("India"); expect((r.data as any).visits[0].place).toBe("Red Fort");
    const j = await runTool("search_personal_journal", { query: "worth it" }, { userId: u.id });
    expect((j.data as any).visits).toHaveLength(1);
  });
});

describe("AI tools: validation, confirmation and safety", () => {
  it("rejects invalid tool arguments without throwing", async () => {
    const r = await runTool("get_saved_places", { limit: 9999, status: "NOPE" }, { userId: u.id });
    expect((r.data as any).error).toBe("Invalid arguments"); expect((r.data as any).issues.length).toBeGreaterThan(0);
    expect(((await runTool("does_not_exist", {}, { userId: u.id })).data as any).error).toMatch(/Unknown tool/);
  });
  it("major changes are only proposed until the user confirms", async () => {
    const before = await db.trip.count({ where: { userId: u.id } });
    const r = await runTool("create_trip", { name: "AI Trip", startDate: "2027-03-01", endDate: "2027-03-03", countryCode: "IN" }, { userId: u.id });
    expect(r.pending?.status).toBe("pending"); expect((r.data as any).status).toBe("awaiting_user_confirmation");
    expect(await db.trip.count({ where: { userId: u.id } })).toBe(before);
    const res: any = await executePending(r.pending!, { userId: u.id });
    expect(await db.trip.count({ where: { userId: u.id } })).toBe(before + 1); expect(res.name).toBe("AI Trip");
    await expect(executePending({ ...r.pending!, tool: "get_saved_places" }, { userId: u.id })).rejects.toThrow(/Not a confirmable/);
  });
  it("confirmation endpoint executes only on explicit confirm and cannot be replayed", async () => {
    setProviderForTests(scripted([() => ({ toolCalls: [{ id: "c1", name: "create_trip", args: { name: "Confirmed Trip", startDate: "2027-04-01", endDate: "2027-04-02" } }] }), () => ({ text: "I've proposed a trip — please confirm." })]));
    const conv = (await u.c.post("/api/ai/conversations")).json;
    const m = await u.c.post(`/api/ai/conversations/${conv.id}/messages`, { text: "make me a trip" });
    // the in-process provider override is not visible to the running server; exercise the stored-action path directly
    if (m.status === 503) {
      const msg = await db.aiMessage.create({ data: { convId: conv.id, role: "assistant", content: "proposal", data: { pending: [{ id: "a1", tool: "create_trip", args: { name: "Confirmed Trip", startDate: "2027-04-01", endDate: "2027-04-02" }, summary: "x", status: "pending" }] } } });
      expect(await db.trip.count({ where: { userId: u.id, name: "Confirmed Trip" } })).toBe(0);
      const ok = await u.c.post("/api/ai/actions", { messageId: msg.id, actionId: "a1", decision: "confirm" });
      expect(ok.json.status).toBe("confirmed"); expect(await db.trip.count({ where: { userId: u.id, name: "Confirmed Trip" } })).toBe(1);
      expect((await u.c.post("/api/ai/actions", { messageId: msg.id, actionId: "a1", decision: "confirm" })).status).toBe(409);
      const other = await newUser("ai-x");
      expect((await other.c.post("/api/ai/actions", { messageId: msg.id, actionId: "a1", decision: "reject" })).status).toBe(404);
    }
  });
  it("update_place_status validates and applies", async () => {
    const p = await db.place.findFirst({ where: { userId: u.id, name: "Agra Fort" } });
    const r: any = (await runTool("update_place_status", { placeId: p!.id, add: ["FAVOURITE"], remove: ["WANT_TO_VISIT"] }, { userId: u.id })).data;
    expect(r.statuses).toEqual(["FAVOURITE"]);
    expect(((await runTool("update_place_status", { placeId: "nope", add: ["FAVOURITE"] }, { userId: u.id })).data as any).error).toMatch(/not found/i);
  });
  it("check_opening_hours says 'unknown' rather than guessing", async () => {
    const p = await db.place.findFirst({ where: { userId: u.id, name: "Hawa Mahal" } });
    const r: any = (await runTool("check_opening_hours", { placeId: p!.id, date: "2026-12-21", time: "10:00" }, { userId: u.id })).data;
    expect(r.status).toBe("unknown");
  });
  it("calculate_route labels the source of its numbers", async () => {
    const r: any = (await runTool("calculate_route", { from_lat: 28.6562, from_lng: 77.241, to_lat: 28.5933, to_lng: 77.2507 }, { userId: u.id })).data;
    expect(r).toHaveLength(3); for (const x of r) expect(["osm-routing", "haversine-estimate"]).toContain(x.source);
  });
  it("tool JSON schemas are valid objects for every provider", () => {
    for (const t of toolSpecs()) { expect((t.parameters as any).type).toBe("object"); expect(t.description.length).toBeGreaterThan(10); }
  });
});

describe("16. AI itinerary generation (validated by deterministic logic)", () => {
  const intentJson = JSON.stringify({ tripName: "India in 6 days", days: 6, cities: [{ name: "Delhi" }, { name: "Agra" }, { name: "Jaipur" }, { name: "Ranthambore", optional: true }], interests: ["history"], mode: "MAX_COVERAGE", startDate: "2027-02-08" });
  it("parses the request, gathers real candidates, plans, validates and can be accepted into a real trip", async () => {
    const p = scripted([
      () => ({ text: intentJson }),
      (req) => { const cands = JSON.parse(req.messages[0].content as string); const by = (c: string) => cands.filter((x: any) => x.city === c).map((x: any) => x.key);
        return { text: JSON.stringify({ days: [{ city: "Delhi", keys: by("Delhi") }, { city: "Delhi", keys: [] }, { city: "Agra", keys: by("Agra") }, { city: "Agra", keys: [] }, { city: "Jaipur", keys: [...by("Jaipur"), "g:INVENTED"] }, { city: "Jaipur", keys: [] }] }) }; },
    ]);
    setProviderForTests(p);
    const proposal = await generateProposal(u.id, "I have 6 days in India. Delhi, Agra, Jaipur, maybe Ranthambore. Maximise sightseeing.");
    expect(proposal.days).toHaveLength(6); expect(proposal.usedLlmSelection).toBe(true);
    const names = proposal.days.flatMap((d) => d.stops.map((s) => s.name));
    expect(names).toEqual(expect.arrayContaining(["Red Fort", "Taj Mahal", "Amber Fort"])); expect(names).not.toContain("INVENTED"); // unknown keys dropped
  });
  it("AI cannot invent places: unknown keys are discarded; times come from the scheduler", async () => {
    setProviderForTests(scripted([() => ({ text: intentJson }), (req) => { const c = JSON.parse(req.messages[0].content as string); return { text: JSON.stringify({ days: [{ city: "Delhi", keys: ["g:FAKE1", c[0].key] }] }) }; }]));
    const proposal = await generateProposal(u.id, "6 days across Delhi Agra Jaipur please make it dense");
    for (const d of proposal.days) { for (const s of d.stops) { expect(s.key).not.toContain("FAKE"); expect(s.arriveMin).toBeGreaterThanOrEqual(8 * 60); expect(s.departMin).toBeGreaterThan(s.arriveMin); } }
    expect(proposal.notes.join(" ")).toMatch(/straight-line estimates/); expect(proposal.notes.join(" ")).toMatch(/Google Places is not configured|saved places/);
  });
  it("falls back to a deterministic geographic plan when the AI output is unusable", async () => {
    setProviderForTests(scripted([() => ({ text: intentJson }), () => ({ text: "not json at all" })]));
    const proposal = await generateProposal(u.id, "6 days across Delhi Agra Jaipur please make it dense");
    expect(proposal.usedLlmSelection).toBe(false); expect(proposal.notes.join(" ")).toMatch(/deterministic geographic plan/);
    expect(proposal.days.flatMap((d) => d.stops).length).toBeGreaterThanOrEqual(5);
    const cities = new Set(proposal.days.filter((d) => d.stops.length).map((d) => d.city)); expect(cities.size).toBeGreaterThanOrEqual(3);
    for (const d of proposal.days) { const cs = new Set(d.stops.map((s) => proposal.candidates.find((c) => c.key === s.key)?.city)); expect(cs.size).toBeLessThanOrEqual(1); } // one city per day
  });
  it("accepting persists a trip with the stops (saved places reused, never duplicated)", async () => {
    setProviderForTests(scripted([() => ({ text: intentJson }), () => ({ text: "garbage" })]));
    const before = await db.place.count({ where: { userId: u.id } });
    const proposal = await generateProposal(u.id, "6 days across Delhi Agra Jaipur please make it dense");
    const trip = await acceptProposal(u.id, proposal);
    const full = await db.trip.findUnique({ where: { id: trip.id }, include: { days: { include: { stops: true } } } });
    expect(full!.days).toHaveLength(6); expect(full!.days.flatMap((d) => d.stops).length).toBe(proposal.days.flatMap((d) => d.stops).length);
    expect(await db.place.count({ where: { userId: u.id } })).toBe(before);
  });
  it("reports a clear error when there are no candidates and no Google", async () => {
    const empty = await newUser("ai-empty");
    setProviderForTests(scripted([() => ({ text: intentJson })]));
    await expect(generateProposal(empty.id, "6 days across Delhi Agra Jaipur please")).rejects.toThrow(/No candidate places/);
  });
  it("without a configured provider the API says so plainly", async () => {
    const saved = { ...process.env }; delete process.env.AI_PROVIDER;
    expect(() => getProvider()).toThrow(AiError); process.env = saved;
  });
});

describe("provider adapters (HTTP shape; fetch stubbed — not a live API test)", () => {
  const req: LlmRequest = { system: "sys", messages: [{ role: "user", content: "hi" }], tools: [{ name: "get_saved_places", description: "d", parameters: { type: "object", properties: {} } }] };
  const run = async (provider: string, key: string, reply: unknown) => {
    const env = { ...process.env }; process.env.AI_PROVIDER = provider; process.env[key] = "k"; process.env.AI_MODEL = "m1";
    const f = vi.fn(async () => new Response(JSON.stringify(reply), { status: 200 })); vi.stubGlobal("fetch", f);
    try { const out = await getProvider().chat(req); return { out, call: f.mock.calls[0] as unknown as [string, RequestInit] }; } finally { vi.unstubAllGlobals(); process.env = env; }
  };
  it("OpenAI", async () => {
    const { out, call } = await run("openai", "OPENAI_API_KEY", { choices: [{ message: { content: "ok", tool_calls: [{ id: "1", function: { name: "get_saved_places", arguments: '{"limit":3}' } }] } }] });
    expect(call[0]).toContain("openai.com/v1/chat/completions"); const b = JSON.parse(call[1].body as string); expect(b.model).toBe("m1"); expect(b.tools[0].function.name).toBe("get_saved_places");
    expect(out.toolCalls[0]).toEqual({ id: "1", name: "get_saved_places", args: { limit: 3 } });
  });
  it("Anthropic", async () => {
    const { out, call } = await run("anthropic", "ANTHROPIC_API_KEY", { content: [{ type: "text", text: "hello" }, { type: "tool_use", id: "tu", name: "get_saved_places", input: { limit: 2 } }] });
    expect(call[0]).toContain("api.anthropic.com/v1/messages"); expect((call[1].headers as any)["x-api-key"]).toBe("k"); expect(JSON.parse(call[1].body as string).tools[0].input_schema.type).toBe("object");
    expect(out.text).toBe("hello"); expect(out.toolCalls[0].args).toEqual({ limit: 2 });
  });
  it("Gemini", async () => {
    const { out, call } = await run("gemini", "GEMINI_API_KEY", { candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: "hi" }, { functionCall: { name: "get_saved_places", args: { limit: 1 } }, thoughtSignature: "sig1" }] } }] });
    expect(call[0]).toContain("generativelanguage.googleapis.com/v1beta/models/m1:generateContent");
    const b = JSON.parse(call[1].body as string);
    expect(b.tools[0].functionDeclarations[0].name).toBe("get_saved_places"); expect(b.tools[0].functionDeclarations[0].parametersJsonSchema.type).toBe("object");
    expect(out.text).toBe("hi"); expect(out.toolCalls[0].name).toBe("get_saved_places"); expect(out.toolCalls[0].meta).toBe("sig1");
  });
  it("Gemini: merges parallel tool results into one turn and echoes thought signatures", async () => {
    const env = { ...process.env }; process.env.AI_PROVIDER = "gemini"; process.env.GEMINI_API_KEY = "k"; process.env.AI_MODEL = "m1";
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "done" }] } }] }), { status: 200 })); vi.stubGlobal("fetch", f);
    try {
      await getProvider().chat({ system: "s", messages: [{ role: "user", content: "go" }, { role: "assistant", content: "", toolCalls: [{ id: "a", name: "t1", args: {}, meta: "S" }, { id: "b", name: "t2", args: {} }] }, { role: "tool", toolCallId: "a", name: "t1", content: "1" }, { role: "tool", toolCallId: "b", name: "t2", content: "2" }] });
      const c = JSON.parse((f.mock.calls[0] as any)[1].body).contents;
      expect(c.map((x: any) => x.role)).toEqual(["user", "model", "user"]);
      expect(c[1].parts[0].thoughtSignature).toBe("S"); expect(c[2].parts).toHaveLength(2);
    } finally { vi.unstubAllGlobals(); process.env = env; }
  });
  it("Gemini: a safety block is reported, and a bad key is an auth error", async () => {
    const env = { ...process.env }; process.env.AI_PROVIDER = "gemini"; process.env.GEMINI_API_KEY = "k";
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 })));
      await expect(getProvider().chat(req)).rejects.toThrow(/blocked: SAFETY/);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } }), { status: 400 })));
      await expect(getProvider().chat(req)).rejects.toMatchObject({ code: "auth" });
    } finally { vi.unstubAllGlobals(); process.env = env; }
  });
  it("Ollama (local)", async () => {
    const { out, call } = await run("ollama", "OLLAMA_BASE_URL", { message: { content: "local", tool_calls: [{ function: { name: "get_saved_places", arguments: { limit: 4 } } }] } });
    expect(call[0]).toContain("/api/chat"); expect(JSON.parse(call[1].body as string).stream).toBe(false); expect(out.text).toBe("local"); expect(out.toolCalls[0].args).toEqual({ limit: 4 });
  });
});
