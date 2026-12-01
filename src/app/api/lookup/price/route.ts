import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { log } from "@/lib/log";
import { fareQuery } from "@/lib/fare";
import { AiUnavailable, AllKeysFailed, aiAvailable, ask } from "@/server/ai";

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
 * Uses the AI chosen in Settings > AI (Gemini with Google Search, or Claude with web search), rotating
 * through your keys. Without any key we hand back a ready-made Google search link instead.
 */
export const POST = route(async ({ user, req }): Promise<Found | NotFound> => {
  const q = await body(req, input);
  const query = fareQuery(q);
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  if (!aiAvailable(user.ai)) return { found: false, note: "no-key", searchUrl };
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

  let a;
  try {
    a = await ask(user.ai, prompt, { search: true, label: "price lookup" });
  } catch (e) {
    if (e instanceof AiUnavailable) return { found: false, note: "no-key", searchUrl };
    const why = e instanceof AllKeysFailed ? e.reasons.at(-1) ?? e.message : e instanceof Error ? e.message : String(e);
    log("warn", "price lookup failed", { err: why });
    return { found: false, note: `Price search failed: ${why}`.slice(0, 200), searchUrl };
  }
  const parsed = parseAnswer(a.text);
  const sources: Source[] = a.sources.slice(0, 4);
  if (!parsed || !parsed.found || !(parsed.amount >= 0)) return { found: false, note: parsed?.note || "Couldn't find a reliable adult price.", searchUrl };
  return { found: true, amount: Math.round(parsed.amount * 100) / 100, currency: parsed.currency, note: parsed.note.slice(0, 160), sources };
}, { limit: 60 });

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
