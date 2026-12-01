/**
 * One entry point for every AI call in Routiq (like Inno-Day-Byte-1's model_client):
 * the provider, model, backup model and keys come from the user's Settings > AI, else the server's keys.
 */
import { modelName, type AiProvider, type KeyCheck } from "@/lib/ai-models";
import { log } from "@/lib/log";
import { POOLS, AllKeysFailed, mask, runOnPool, slot, splitSlot } from "./pool";
import { classifyClaude, classifyGemini, claudeCall, geminiCall, geminiFlashModels, type Answer } from "./providers";
import { activeProvider, keysFor, parseAi, priorityFor, type AiSettings } from "./settings";

export { AllKeysFailed };
export class AiUnavailable extends Error {}

const call = (p: AiProvider) => (p === "gemini" ? geminiCall : claudeCall);
const classify = (p: AiProvider) => (p === "gemini" ? classifyGemini : classifyClaude);

/** True when this user's AI calls have at least one key to use. */
export const aiAvailable = (raw: unknown) => activeProvider(parseAi(raw)) !== null;

/** Ask the user's AI, with web search on if `search`. Throws AiUnavailable / AllKeysFailed. */
export async function ask(rawSettings: unknown, prompt: string, opts: { search?: boolean; label?: string } = {}): Promise<Answer & { provider: AiProvider; model: string }> {
  const s: AiSettings = parseAi(rawSettings);
  const p = activeProvider(s);
  if (!p) throw new AiUnavailable("No AI key is set. Add one in Settings > AI.");
  const keys = keysFor(s, p);
  const prio = priorityFor(s, p);
  const model = s.models[p];
  let backup = s.backupModels[p];

  // Gemini retires model names (gemini-2.5-flash started answering 404). If the chosen model is gone and
  // no backup is set, use the newest Flash model the key can call.
  const pool = POOLS[p];
  if (p === "gemini" && !backup && pool.modelGone(model) && keys[0]) backup = (await geminiFlashModels(keys[0] ?? prio[0]))[0] ?? "";

  const run = (m: string, b: string) => runOnPool(pool, {
    label: opts.label ?? `${p} call`,
    slots: keys.map((k) => slot(m, k)), priority: prio.map((k) => slot(m, k)),
    backup: b ? keys.map((k) => slot(b, k)) : undefined, backupPriority: b ? prio.map((k) => slot(b, k)) : undefined,
    classify: classify(p),
    go: async (sl) => { const { model: mm, key } = splitSlot(sl); return { ...(await call(p)(key, mm, prompt, { search: opts.search })), provider: p, model: mm }; },
  });

  try {
    return await run(model, backup);
  } catch (e) {
    // the chosen model was just found retired: one more go on the newest available Flash model
    if (p === "gemini" && !backup && e instanceof AllKeysFailed && pool.modelGone(model)) {
      const next = (await geminiFlashModels(keys[0] ?? prio[0]))[0];
      if (next && next !== model) { log("info", "gemini model retired, using newest flash", { from: model, to: next }); return run(next, ""); }
    }
    throw e;
  }
}

/** Try every key once with a tiny prompt (Settings > AI > Check keys). */
export async function checkKeys(rawSettings: unknown, provider: AiProvider): Promise<{ provider: AiProvider; model: string; modelName: string; results: KeyCheck[] }> {
  const s = parseAi(rawSettings);
  const model = s.models[provider];
  const list = [...(s.priorityKeys[provider] ? [{ key: s.priorityKeys[provider], priority: true }] : []), ...keysFor(s, provider).map((key) => ({ key, priority: false }))];
  const results = await Promise.all(list.map(async ({ key, priority }): Promise<KeyCheck> => {
    const t = Date.now();
    try {
      await call(provider)(key, model, "Reply with the single word OK.", { maxTokens: 64 });
      POOLS[provider].ok(slot(model, key));
      return { key: mask(key), priority, ok: true, kind: "ok", reason: "works", ms: Date.now() - t };
    } catch (e) {
      const c = classify(provider)(e);
      POOLS[provider].fail(slot(model, key), c);
      return { key: mask(key), priority, ok: false, kind: c.kind, reason: c.reason, ms: Date.now() - t };
    }
  }));
  return { provider, model, modelName: modelName(provider, model), results };
}

export function poolStatus(rawSettings: unknown, provider: AiProvider) {
  const s = parseAi(rawSettings);
  const m = s.models[provider];
  return POOLS[provider].status(keysFor(s, provider).map((k) => slot(m, k)));
}
