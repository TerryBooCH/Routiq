import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";

export async function validateLinks(userId: string, tripId?: string | null, stopId?: string | null) {
  if (tripId && !(await db.trip.findFirst({ where: { id: tripId, userId }, select: { id: true } }))) throw new HttpError(404, "Trip not found");
  if (stopId) {
    const s = await db.itineraryStop.findFirst({ where: { id: stopId, day: { trip: { userId } } }, select: { day: { select: { tripId: true } } } });
    if (!s) throw new HttpError(404, "Stop not found");
    if (tripId && s.day.tripId !== tripId) throw new HttpError(400, "Stop does not belong to that trip");
  }
}
