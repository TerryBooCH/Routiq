import { body, HttpError, route, z } from "@/lib/api";
import { db } from "@/lib/db";
import { AI_MODELS, MAX_API_KEYS, isAiModel, type AiProvider } from "@/lib/ai-models";
import { parseAi, uniqueKeys, viewAi, type AiSettings } from "@/server/ai/settings";
import { poolStatus } from "@/server/ai";

export const dynamic = "force-dynamic";

const view = (raw: unknown) => {
  const s = parseAi(raw);
  return { ...viewAi(s), status: { gemini: poolStatus(raw, "gemini"), claude: poolStatus(raw, "claude") } };
};

export const GET = route(async ({ user }) => view(user.ai));

const provider = z.enum(["gemini", "claude"]);
const schema = z.object({
  provider: provider.optional(),
  model: z.object({ provider, model: z.string() }).optional(),
  backupModel: z.object({ provider, model: z.string() }).optional(), // "" = off
  addKeys: z.object({ provider, keys: z.array(z.string().trim().max(300)).max(MAX_API_KEYS) }).optional(),
  removeKey: z.object({ provider, index: z.number().int().min(0) }).optional(),
  clearKeys: provider.optional(),
  priorityKey: z.object({ provider, key: z.string().trim().max(300) }).optional(), // "" = remove
  priorityOn: z.boolean().optional(),
});

export const PUT = route(async ({ user, req }) => {
  const i = await body(req, schema);
  const s: AiSettings = parseAi(user.ai);
  const check = (p: AiProvider, m: string) => { if (m && !isAiModel(p, m)) throw new HttpError(400, `Pick one of: ${AI_MODELS[p].map((x) => x.id).join(", ")}`); };
  if (i.provider) s.provider = i.provider;
  if (i.model) { check(i.model.provider, i.model.model); s.models[i.model.provider] = i.model.model; }
  if (i.backupModel) { check(i.backupModel.provider, i.backupModel.model); s.backupModels[i.backupModel.provider] = i.backupModel.model; }
  if (i.addKeys) {
    const p = i.addKeys.provider;
    // one per line, or several pasted together separated by commas / spaces
    const fresh = i.addKeys.keys.flatMap((k) => k.split(/[\s,;]+/));
    s.keys[p] = uniqueKeys([...s.keys[p], ...fresh]);
  }
  if (i.removeKey) s.keys[i.removeKey.provider] = s.keys[i.removeKey.provider].filter((_, n) => n !== i.removeKey!.index);
  if (i.clearKeys) s.keys[i.clearKeys] = [];
  if (i.priorityKey) s.priorityKeys[i.priorityKey.provider] = i.priorityKey.key;
  if (i.priorityOn !== undefined) s.priorityOn = i.priorityOn;
  const u = await db.user.update({ where: { id: user.id }, data: { ai: s }, select: { ai: true } });
  return view(u.ai);
}, { limit: 60 });
