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

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  let res: Response;
  try {
    res = await fetch(`${process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0 } }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    log("warn", "fare lookup failed", { err: e instanceof Error ? e.message : String(e) });
    return { found: false, note: "The price search timed out.", searchUrl };
  }
  if (!res.ok) {
    log("warn", "fare lookup http error", { status: res.status, body: (await res.text()).slice(0, 300) });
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

function parseAnswer(text: string): { found: boolean; amount: number; currency: string; note: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    return { found: !!j.found, amount: Number(j.amount), currency: String(j.currency ?? ""), note: String(j.note ?? "") };
  } catch { return null; }
}
