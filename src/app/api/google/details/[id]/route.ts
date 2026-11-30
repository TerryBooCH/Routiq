import { route, HttpError } from "@/lib/api";
import { GoogleError, placeDetails } from "@/lib/google";
import { gToInput } from "@/server/google-draft";
import { findDuplicates } from "@/server/places";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  try {
    const g = await placeDetails(params.id);
    return { place: g, draft: gToInput(g), duplicates: await findDuplicates(user.id, gToInput(g)) };
  } catch (e) {
    if (e instanceof GoogleError) throw new HttpError(e.status, e.message, { code: e.code });
    throw e;
  }
});
