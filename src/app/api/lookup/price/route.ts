import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { log } from "@/lib/log";
import { fareQuery } from "@/lib/fare";

export const dynamic = "force-dynamic";

const s = (n: number) => z.string().trim().max(n).default("");
const input = z.object({
  kind: z.enum(["ride", "entry"]),
  from: s(200), to: s(200), mode: s(40), service: s(200),
  place: s(300), city: s(200), date: s(20), currency: s(8),
});

type Source = { title: string; url: string };
type Found = { found: true; amount: number; currency: string; note: string; sources: Source[] };
type NotFound = { found: false; note: string; searchUrl: string };

/**
 * Looks up an adult fare / adult entry price on the web.
 * With GEMINI_API_KEY set, Gemini answers using Google Search grounding and we return the number plus its sources.
 * Without a key we hand back a ready-made Google search link instead.
 */
export const POST = route(async ({ user, req }): Promise<Found | NotFound> => {
  const q = await body(req, input);
  const query = fareQuery(q);
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { found: false, note: "no-key", searchUrl };
  if (!(await rateLimit(`fare:${user.id}`, Number(process.env.FARE_LOOKUPS_PER_DAY) || 150, 86400))) {
    throw new HttpError(429, "Daily price lookup limit reached. Try again tomorrow.");
  }

  const cur = q.currency || "the local currency";
  const prompt = [
    `Search the web and find the current price for ONE ADULT (not child, not senior, no discount pass, no rail pass) for:`,
    q.kind === "ride"
      ? `a ${q.mode || "public transport"} trip from "${q.from}" to "${q.to}"${q.service ? ` on "${q.service}"` : ""}${q.city ? ` (near ${q.city})` : ""}${q.date ? ` around ${q.date}` : ""}. If there are several classes, use the standard / cheapest reserved-or-unreserved regular adult ticket.`
      : `general adult admission to "${q.place}"${q.city ? ` in ${q.city}` : ""}${q.date ? ` around ${q.date}` : ""}. If entry is free, the amount is 0.`,
    `Give the amount in ${cur}. If the source quotes a different currency, convert at a current rate and say so in the note.`,
    `Reply with ONLY a JSON object, no markdown: {"found": true|false, "amount": number, "currency": "code or symbol", "note": "under 120 characters: which ticket this is"}.`,
    `If you cannot find a reliable price, reply {"found": false, "amount": 0, "currency": "", "note": "why"}.`,
  ].join("\n");

  let res: Response;
  try {
    res = await askGemini(key, prompt);
  } catch (e) {
    log("warn", "fare lookup failed", { err: e instanceof Error ? e.message : String(e) });
    return { found: false, note: "The price search timed out.", searchUrl };
  }
  if (!res.ok) {
    log("warn", "fare lookup http error", { status: res.status, model: lastModel, body: (await res.text()).slice(0, 300) });
    return { found: false, note: "The price search is not available right now.", searchUrl };
  }
  const data = await res.json() as {
    candidates?: { content?: { parts?: { text?: string }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[];
  };
  const c = data.candidates?.[0];
  const text = (c?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  const parsed = parseAnswer(text);
  const sources: Source[] = (c?.groundingMetadata?.groundingChunks ?? [])
    .map((g) => ({ title: g.web?.title ?? "", url: g.web?.uri ?? "" }))
    .filter((x) => /^https?:\/\//.test(x.url)).slice(0, 4);
  if (!parsed || !parsed.found || !(parsed.amount >= 0)) return { found: false, note: parsed?.note || "Couldn't find a reliable adult price.", searchUrl };
  return { found: true, amount: Math.round(parsed.amount * 100) / 100, currency: parsed.currency, note: parsed.note.slice(0, 160), sources };
}, { limit: 60 });

/* ------------------------------------------------------------------ */
/* Gemini model choice.
 * Google retires model names (gemini-2.5-flash started returning 404 "no longer available").
 * We try GEMINI_MODEL / a sensible default first, and on a 404 ask the API which models this key
 * can use and switch to the newest Flash model. The pick is remembered until the server restarts. */

const API = () => process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com";
const DEFAULT_MODELS = ["gemini-flash-latest", "gemini-3.8-flash"];
let pickedModel: string | null = null;
let lastModel = "";

async function callModel(key: string, model: string, prompt: string): Promise<Response> {
  lastModel = model;
  return fetch(`${API()}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0 } }),
    signal: AbortSignal.timeout(45_000),
  });
}

/** Newest-first list of Flash models this key can call generateContent on. */
async function availableFlashModels(key: string): Promise<string[]> {
  try {
    const out: string[] = [];
    let page = "";
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${API()}/v1beta/models?pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) break;
      const j = await r.json() as { models?: { name?: string; supportedGenerationMethods?: string[] }[]; nextPageToken?: string };
      for (const m of j.models ?? []) {
        const name = (m.name ?? "").replace(/^models\//, "");
        if (!m.supportedGenerationMethods?.includes("generateContent")) continue;
        if (!/flash/i.test(name) || /lite|image|tts|audio|live|embedding|thinking|exp|preview/i.test(name)) continue;
        out.push(name);
      }
      if (!j.nextPageToken) break;
      page = j.nextPageToken;
    }
    const ver = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
    return out.sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  } catch (e) {
    log("warn", "gemini model list failed", { err: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

async function askGemini(key: string, prompt: string): Promise<Response> {
  const first = [pickedModel, process.env.GEMINI_MODEL, ...DEFAULT_MODELS].filter((m, i, a): m is string => !!m && a.indexOf(m) === i);
  const tried = new Set<string>();
  let res: Response | null = null;
  const tryOne = async (m: string) => {
    if (res && !res.bodyUsed) await res.body?.cancel().catch(() => {});
    tried.add(m);
    res = await callModel(key, m, prompt);
    if (res.ok) pickedModel = m;
    return res.status !== 404 && res.status !== 400;
  };
  for (const m of first) if (await tryOne(m)) return res!;
  // every name we know was refused: ask the API what this key can use
  for (const m of (await availableFlashModels(key)).filter((x) => !tried.has(x)).slice(0, 3)) {
    if (await tryOne(m)) { log("info", "fare lookup switched model", { model: m }); return res!; }
  }
  return res!;
}

function parseAnswer(text: string): { found: boolean; amount: number; currency: string; note: string } | null {
  // the model sometimes wraps the JSON in ```json fences or adds a sentence; take the last {...} that parses
  const blocks = text.match(/\{[^{}]*\}/g) ?? [];
  for (const b of blocks.reverse()) {
    try {
      const j = JSON.parse(b);
      if (!("found" in j) && !("amount" in j)) continue;
      const amount = typeof j.amount === "number" ? j.amount : Number(String(j.amount ?? "").replace(/[^\d.]/g, ""));
      return { found: j.found !== false && j.found !== "false", amount, currency: String(j.currency ?? ""), note: String(j.note ?? "") };
    } catch { /* try the next one */ }
  }
  return null;
}
