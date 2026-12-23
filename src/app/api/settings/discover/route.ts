import { body, route, z } from "@/lib/api";
import { db } from "@/lib/db";
import { maskKey } from "@/lib/ai-models";
import { parseAi, sourceKeys } from "@/server/ai/settings";
import { checkTavily, checkYoutube } from "@/server/discover/sources";

export const dynamic = "force-dynamic";

/** Discover's two free keys. Only their last 4 characters ever leave the server. */
const view = (raw: unknown) => {
  const mine = parseAi(raw).sources, used = sourceKeys(raw);
  const one = (k: "youtube" | "tavily") => ({ key: mine[k] ? maskKey(mine[k]) : "", server: !mine[k] && !!used[k] });
  return { youtube: one("youtube"), tavily: one("tavily") };
};

export const GET = route(async ({ user }) => view(user.ai));

const name = z.enum(["youtube", "tavily"]);
/** Save a key ("" = remove). A new key is tried first, so a typo shows up here and not halfway through a search. */
export const PUT = route(async ({ user, req }) => {
  const i = await body(req, z.object({ name, key: z.string().trim().max(300).regex(/^\S*$/, "A key has no spaces in it") }));
  const check = i.key ? await (i.name === "youtube" ? checkYoutube : checkTavily)(i.key) : null;
  if (check && !check.ok) return { ...view(user.ai), check: { name: i.name, ...check } };
  const s = parseAi(user.ai);
  s.sources[i.name] = i.key;
  const u = await db.user.update({ where: { id: user.id }, data: { ai: s }, select: { ai: true } });
  return { ...view(u.ai), check: check ? { name: i.name, ...check } : null };
}, { limit: 20 });

/** Try the key in use. */
export const POST = route(async ({ user, req }) => {
  const i = await body(req, z.object({ name }));
  const key = sourceKeys(user.ai)[i.name];
  return { check: { name: i.name, ...(key ? await (i.name === "youtube" ? checkYoutube : checkTavily)(key) : { ok: false, note: "no key yet" }) } };
}, { limit: 20 });
