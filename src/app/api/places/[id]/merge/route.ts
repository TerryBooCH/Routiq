import { z } from "zod";
import { body, route } from "@/lib/api";
import { mergePlaces } from "@/server/places";

// Merges {sourceId} INTO the place in the URL.
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const { sourceId } = await body(req, z.object({ sourceId: z.string() }));
  return mergePlaces(user.id, params.id, sourceId);
});
