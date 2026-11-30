import { z } from "zod";
import { body, route } from "@/lib/api";
import { findDuplicates } from "@/server/places";

export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ name: z.string(), lat: z.number(), lng: z.number(), address: z.string().nullish(), googlePlaceId: z.string().nullish() }));
  return { duplicates: await findDuplicates(user.id, i) };
});
