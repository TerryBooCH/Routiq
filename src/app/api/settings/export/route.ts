import { db } from "@/lib/db";
import { route } from "@/lib/api";

// Full account export (GDPR-style). Passwords hashes are never exported.
export const GET = route(async ({ user }) => {
  const uid = user.id;
  const data = {
    exportedAt: new Date().toISOString(), version: 1,
    user: { email: user.email, name: user.name, homeCurrency: user.homeCurrency },
    preferences: await db.travelPreference.findUnique({ where: { userId: uid } }),
    categories: await db.placeCategory.findMany({ where: { userId: uid } }),
    tags: await db.tag.findMany({ where: { userId: uid } }),
    countries: await db.country.findMany({ where: { userId: uid }, include: { cities: true } }),
    places: await db.place.findMany({ where: { userId: uid }, include: { tags: true, notes: true, photos: true } }),
    collections: await db.collection.findMany({ where: { userId: uid }, include: { places: true } }),
    visits: await db.visit.findMany({ where: { userId: uid }, include: { photos: true } }),
    trips: await db.trip.findMany({ where: { userId: uid }, include: { days: { include: { stops: true } }, accommodations: true, flights: true, transports: true, reservations: true, packing: true } }),
    expenses: await db.travelExpense.findMany({ where: { userId: uid } }),
    exchangeRates: await db.exchangeRate.findMany({ where: { userId: uid } }),
    journal: await db.journalEntry.findMany({ where: { userId: uid }, include: { photos: true } }),
    aiConversations: await db.aiConversation.findMany({ where: { userId: uid }, include: { messages: true } }),
    note: "Uploaded image files are stored under the server's uploads directory (see README backup section).",
  };
  return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="routiq-export.json"' } });
});
