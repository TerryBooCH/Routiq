/**
 * One entry point for every AI call in Routiq (like Inno-Day-Byte-1's model_client):
 * the provider, model, backup model and keys come from the user's Settings > AI, else the server's keys.
 */
import { AI_MODELS, modelName, type AiProvider, type KeyCheck } from "@/lib/ai-models";
import { log } from "@/lib/log";
import { POOLS, AllKeysFailed, mask, runOnPool, slot, splitSlot } from "./pool";
import { classifyClaude, classifyGemini, claudeCall, geminiCall, geminiFlashModels, type Answer, type Media } from "./providers";
import { activeProvider, keysFor, parseAi, priorityFor, type AiSettings } from "./settings";

const WEB = "~web";

export { AllKeysFailed };
export class AiUnavailable extends Error {}

const call = (p: AiProvider) => (p === "gemini" ? geminiCall : claudeCall);
const classify = (p: AiProvider) => (p === "gemini" ? classifyGemini : classifyClaude);

/** True when this user's AI calls have at least one key to use. */
export const aiAvailable = (raw: unknown) => activeProvider(parseAi(raw)) !== null;

/** The provider this user's calls go to (null = no key). */
export const aiProvider = (raw: unknown) => activeProvider(parseAi(raw));

/** A failure that is about quota or billing, where another model (or no web search) may still work. */
export const isQuotaFailure = (e: unknown) =>
  e instanceof AllKeysFailed && e.reasons.length > 0 && e.reasons.every((r) => /\(429\)|quota|billing|credit/i.test(r));

/**
 * Ask the user's AI, with web search on if `search`. Throws AiUnavailable / AllKeysFailed.
 * otherModels: if every key is out of quota on the chosen (and backup) model, try the provider's other
 * models too, since quota is counted per model.
 */
export async function ask(rawSettings: unknown, prompt: string, opts: { search?: boolean; label?: string; otherModels?: boolean; maxTokens?: number; media?: Media } = {}): Promise<Answer & { provider: AiProvider; model: string }> {
  const s: AiSettings = parseAi(rawSettings);
  const p = activeProvider(s);
  if (!p) throw new AiUnavailable("No AI key is set. Add one in Settings > AI.");
  const keys = keysFor(s, p);
  const prio = priorityFor(s, p);
  const model = s.models[p];
  let backup = s.backupModels[p];
  // web-search calls have their own quota, so they rest separately from plain calls on the same key
  const tag = (m: string) => (opts.search ? `${m}${WEB}` : m);
  const untag = (m: string) => m.replace(WEB, "");

  // Gemini retires model names (gemini-2.5-flash started answering 404). If the chosen model is gone and
  // no backup is set, use the newest Flash model the key can call.
  const pool = POOLS[p];
  if (p === "gemini" && !backup && pool.modelGone(tag(model)) && keys[0]) backup = (await geminiFlashModels(keys[0] ?? prio[0]))[0] ?? "";

  const run = (m: string, b: string) => runOnPool(pool, {
    label: opts.label ?? `${p} call`,
    slots: keys.map((k) => slot(tag(m), k)), priority: prio.map((k) => slot(tag(m), k)),
    backup: b ? keys.map((k) => slot(tag(b), k)) : undefined, backupPriority: b ? prio.map((k) => slot(tag(b), k)) : undefined,
    classify: classify(p),
    go: async (sl) => { const { model: mm, key } = splitSlot(sl); const m2 = untag(mm); return { ...(await call(p)(key, m2, prompt, { search: opts.search, maxTokens: opts.maxTokens, media: opts.media })), provider: p, model: m2 }; },
  });

  let err: unknown;
  try {
    return await run(model, backup);
  } catch (e) {
    err = e;
    // the chosen model was just found retired: one more go on the newest available Flash model
    if (p === "gemini" && !backup && e instanceof AllKeysFailed && pool.modelGone(tag(model))) {
      const next = (await geminiFlashModels(keys[0] ?? prio[0]))[0];
      if (next && next !== model) {
        log("info", "gemini model retired, using newest flash", { from: model, to: next });
        try { return await run(next, ""); } catch (e2) { err = e2; }
      }
    }
  }
  if (opts.otherModels && (isQuotaFailure(err) || (err instanceof AllKeysFailed && pool.modelGone(tag(model))))) {
    for (const other of AI_MODELS[p].map((x) => x.id as string).filter((m) => m !== model && m !== backup && !pool.modelGone(tag(m)))) {
      try {
        const r = await run(other, "");
        log("info", `${opts.label ?? "ai"}: used ${other} (chosen model out of quota)`, { model: other });
        return r;
      } catch (e) {
        if (!isQuotaFailure(e) && !(e instanceof AllKeysFailed)) throw e;
        err = e;
      }
    }
  }
  throw err;
}

/**
 * Try every key once with a tiny prompt (Settings > AI > Check keys), then once more with web search
 * (what price lookups use), so you can tell "key is fine but web search isn't allowed / out of quota".
 */
export async function checkKeys(rawSettings: unknown, provider: AiProvider): Promise<{ provider: AiProvider; model: string; modelName: string; results: KeyCheck[] }> {
  const s = parseAi(rawSettings);
  const model = s.models[provider];
  const list = [...(s.priorityKeys[provider] ? [{ key: s.priorityKeys[provider], priority: true }] : []), ...keysFor(s, provider).map((key) => ({ key, priority: false }))];
  const tryOnce = async (key: string, search: boolean) => {
    const t = Date.now();
    const sl = slot(search ? `${model}${WEB}` : model, key);
    try {
      await call(provider)(key, model, search ? "Search the web: what is today's date? Reply in one short line." : "Reply with the single word OK.", { maxTokens: search ? 256 : 64, search });
      POOLS[provider].ok(sl);
      return { ok: true, kind: "ok", reason: "works", ms: Date.now() - t };
    } catch (e) {
      const c = classify(provider)(e);
      POOLS[provider].fail(sl, c);
      return { ok: false, kind: c.kind, reason: c.reason, ms: Date.now() - t };
    }
  };
  const results = await Promise.all(list.map(async ({ key, priority }): Promise<KeyCheck> => {
    const plain = await tryOnce(key, false);
    if (!plain.ok) return { key: mask(key), priority, ...plain };
    const web = await tryOnce(key, true);
    return { key: mask(key), priority, ...plain, web: web.ok, webReason: web.ok ? "" : web.reason };
  }));
  return { provider, model, modelName: modelName(provider, model), results };
}

export function poolStatus(rawSettings: unknown, provider: AiProvider) {
  const s = parseAi(rawSettings);
  const m = s.models[provider];
  return POOLS[provider].status(keysFor(s, provider).map((k) => slot(m, k)));
}
