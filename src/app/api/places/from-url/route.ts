import { z } from "zod";
import { body, route } from "@/lib/api";
import { draftFromUrl } from "@/server/google-draft";
import { findDuplicates } from "@/server/places";

// Returns a draft (not saved) plus any duplicate candidates so the UI can confirm/merge.
export const POST = route(async ({ req, user }) => {
  const { url } = await body(req, z.object({ url: z.string().url().max(2000) }));
  const r = await draftFromUrl(url);
  return { ...r, duplicates: await findDuplicates(user.id, r.draft) };
}, { limit: 60 });
