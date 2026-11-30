import { z } from "zod";
import { body, route } from "@/lib/api";
import { addStop, buildDayView } from "@/server/trips";
import { modeEnum } from "@/server/google-routes";

export const POST = route<{ id: string; dayId: string }>(async ({ req, user, params }) => {
  const i = await body(req, z.object({
    placeId: z.string().nullish(), kind: z.enum(["PLACE", "MEAL", "FREE"]).optional(), title: z.string().max(120).nullish(), durationMin: z.number().int().min(5).max(1440).optional(),
    travelMode: modeEnum.optional(), priority: z.number().int().min(1).max(5).optional(), arriveMin: z.number().int().min(0).max(2880).nullish(), notes: z.string().max(3000).nullish(),
    position: z.number().int().min(0).optional(), bookingRequired: z.boolean().optional(), booking: z.string().max(500).nullish(),
  }));
  const r = await addStop(user.id, params.id, params.dayId, i);
  return Response.json({ ...r, day: await buildDayView(user.id, params.id, params.dayId) }, { status: 201 });
});
