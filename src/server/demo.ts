import type { Period } from "@/lib/hours";
import { db } from "@/lib/db";
import { createTrip, addStop } from "./trips";
import { categoryIdByName, tagIds, upsertCountryCity } from "./taxonomy";
import { normaliseName } from "@/lib/normalise";

const daily = (open: number, close: number): Period[] => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: { day: d, hour: open }, close: { day: d, hour: close } }));
const closedMon = (open: number, close: number): Period[] => [0, 2, 3, 4, 5, 6].map((d) => ({ open: { day: d, hour: open }, close: { day: d, hour: close } }));
const ALWAYS: Period[] = [{ open: { day: 0, hour: 0 } }];

type D = { n: string; lat: number; lng: number; cat: string; cc: string; city: string; tz: string; tags?: string[]; mins?: number; pri?: number; hours?: Period[]; st?: ("WANT_TO_VISIT" | "VISITED" | "FAVOURITE" | "PLANNED")[]; cost?: number; cur?: string };
// Ratings / review counts are intentionally NOT included: sample data must not invent popularity metrics.
const PLACES: D[] = [
  { n: "Gardens by the Bay", lat: 1.2816, lng: 103.8636, cat: "Nature", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Must Visit", "Scenic"], mins: 150, pri: 5, hours: daily(5, 24), st: ["VISITED", "FAVOURITE"] },
  { n: "Marina Bay Sands SkyPark", lat: 1.2834, lng: 103.8607, cat: "Attraction", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Instagram Worthy"], mins: 75, pri: 4, hours: daily(9, 22), st: ["VISITED"], cost: 32, cur: "SGD" },
  { n: "Maxwell Food Centre", lat: 1.2805, lng: 103.8445, cat: "Food", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Cheap", "Local Favourite"], mins: 60, pri: 5, hours: daily(8, 20), st: ["VISITED", "FAVOURITE"], cost: 8, cur: "SGD" },
  { n: "Lau Pa Sat", lat: 1.2806, lng: 103.8504, cat: "Food", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Cheap", "Nightlife"], mins: 75, pri: 3, hours: ALWAYS, st: ["WANT_TO_VISIT"] },
  { n: "Sultan Mosque", lat: 1.3022, lng: 103.859, cat: "Historical Site", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Cultural", "Historical"], mins: 45, pri: 3, hours: daily(10, 16), st: ["VISITED"] },
  { n: "Singapore Botanic Gardens", lat: 1.3138, lng: 103.8159, cat: "Nature", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Family Friendly", "Scenic"], mins: 120, pri: 4, hours: daily(5, 24), st: ["WANT_TO_VISIT"] },
  { n: "Jewel Changi Airport", lat: 1.3602, lng: 103.9897, cat: "Attraction", cc: "SG", city: "Singapore", tz: "Asia/Singapore", tags: ["Family Friendly"], mins: 90, pri: 3, hours: ALWAYS, st: ["VISITED"] },

  { n: "Senso-ji", lat: 35.7148, lng: 139.7967, cat: "Historical Site", cc: "JP", city: "Tokyo", tz: "Asia/Tokyo", tags: ["Cultural", "Must Visit", "Historical"], mins: 75, pri: 5, hours: daily(6, 17), st: ["PLANNED"] },
  { n: "Meiji Jingu", lat: 35.6764, lng: 139.6993, cat: "Historical Site", cc: "JP", city: "Tokyo", tz: "Asia/Tokyo", tags: ["Cultural", "Scenic"], mins: 75, pri: 4, hours: daily(6, 17), st: ["PLANNED"] },
  { n: "Tsukiji Outer Market", lat: 35.6655, lng: 139.7707, cat: "Food", cc: "JP", city: "Tokyo", tz: "Asia/Tokyo", tags: ["Local Favourite", "Cheap"], mins: 90, pri: 5, hours: daily(5, 14), st: ["PLANNED"] },
  { n: "Tokyo Skytree", lat: 35.7101, lng: 139.8107, cat: "Attraction", cc: "JP", city: "Tokyo", tz: "Asia/Tokyo", tags: ["Instagram Worthy"], mins: 90, pri: 3, hours: daily(10, 21), st: ["WANT_TO_VISIT"], cost: 2100, cur: "JPY" },
  { n: "Fushimi Inari Taisha", lat: 34.9671, lng: 135.7727, cat: "Historical Site", cc: "JP", city: "Kyoto", tz: "Asia/Tokyo", tags: ["Must Visit", "Hiking", "Instagram Worthy"], mins: 120, pri: 5, hours: ALWAYS, st: ["PLANNED"] },
  { n: "Kinkaku-ji", lat: 35.0394, lng: 135.7292, cat: "Historical Site", cc: "JP", city: "Kyoto", tz: "Asia/Tokyo", tags: ["Must Visit", "Winter", "Snow"], mins: 60, pri: 5, hours: daily(9, 17), st: ["PLANNED"], cost: 500, cur: "JPY" },
  { n: "Arashiyama Bamboo Grove", lat: 35.0094, lng: 135.6668, cat: "Nature", cc: "JP", city: "Kyoto", tz: "Asia/Tokyo", tags: ["Scenic", "Photography"], mins: 60, pri: 4, hours: ALWAYS, st: ["PLANNED"] },
  { n: "Nishiki Market", lat: 35.005, lng: 135.7646, cat: "Food", cc: "JP", city: "Kyoto", tz: "Asia/Tokyo", tags: ["Local Favourite"], mins: 75, pri: 4, hours: daily(10, 18), st: ["WANT_TO_VISIT"] },

  { n: "Sydney Opera House", lat: -33.8568, lng: 151.2153, cat: "Attraction", cc: "AU", city: "Sydney", tz: "Australia/Sydney", tags: ["Must Visit", "Instagram Worthy"], mins: 90, pri: 5, hours: daily(9, 17), st: ["WANT_TO_VISIT"] },
  { n: "Bondi Beach", lat: -33.8915, lng: 151.2767, cat: "Nature", cc: "AU", city: "Sydney", tz: "Australia/Sydney", tags: ["Scenic", "Family Friendly"], mins: 120, pri: 4, hours: ALWAYS, st: ["WANT_TO_VISIT"] },
  { n: "Royal Botanic Garden Sydney", lat: -33.8642, lng: 151.2166, cat: "Nature", cc: "AU", city: "Sydney", tz: "Australia/Sydney", tags: ["Scenic"], mins: 90, pri: 3, hours: daily(7, 18), st: ["WANT_TO_VISIT"] },
  { n: "Queen Victoria Market", lat: -37.8076, lng: 144.9568, cat: "Shopping", cc: "AU", city: "Melbourne", tz: "Australia/Melbourne", tags: ["Local Favourite", "Cheap"], mins: 90, pri: 4, hours: closedMon(6, 15), st: ["WANT_TO_VISIT"] },
  { n: "Twelve Apostles", lat: -38.6624, lng: 143.1049, cat: "Nature", cc: "AU", city: "Port Campbell", tz: "Australia/Melbourne", tags: ["Scenic", "Photography"], mins: 90, pri: 5, hours: ALWAYS, st: ["WANT_TO_VISIT"] },
  { n: "Uluru-Kata Tjuta National Park", lat: -25.3444, lng: 131.0369, cat: "Nature", cc: "AU", city: "Uluru", tz: "Australia/Darwin", tags: ["Must Visit", "Cultural"], mins: 240, pri: 5, hours: daily(5, 20), st: ["WANT_TO_VISIT"] },

  { n: "Red Fort", lat: 28.6562, lng: 77.241, cat: "Historical Site", cc: "IN", city: "Delhi", tz: "Asia/Kolkata", tags: ["Historical", "Must Visit"], mins: 120, pri: 4, hours: closedMon(9, 17), st: ["PLANNED"], cost: 35, cur: "INR" },
  { n: "Humayun's Tomb", lat: 28.5933, lng: 77.2507, cat: "Historical Site", cc: "IN", city: "Delhi", tz: "Asia/Kolkata", tags: ["Historical", "Photography"], mins: 90, pri: 4, hours: daily(6, 18), st: ["PLANNED"] },
  { n: "Taj Mahal", lat: 27.1751, lng: 78.0421, cat: "Historical Site", cc: "IN", city: "Agra", tz: "Asia/Kolkata", tags: ["Must Visit", "Instagram Worthy", "Historical"], mins: 180, pri: 5, hours: [0, 1, 2, 3, 4, 6].map((d) => ({ open: { day: d, hour: 6 }, close: { day: d, hour: 19 } })), st: ["PLANNED"] },
  { n: "Agra Fort", lat: 27.1795, lng: 78.0211, cat: "Historical Site", cc: "IN", city: "Agra", tz: "Asia/Kolkata", tags: ["Historical"], mins: 120, pri: 4, hours: daily(6, 18), st: ["PLANNED"] },
  { n: "Amber Fort", lat: 26.9855, lng: 75.8513, cat: "Historical Site", cc: "IN", city: "Jaipur", tz: "Asia/Kolkata", tags: ["Historical", "Must Visit"], mins: 150, pri: 5, hours: daily(8, 17), st: ["PLANNED"] },
  { n: "Hawa Mahal", lat: 26.9239, lng: 75.8267, cat: "Historical Site", cc: "IN", city: "Jaipur", tz: "Asia/Kolkata", tags: ["Photography"], mins: 45, pri: 4, hours: daily(9, 17), st: ["PLANNED"] },
  { n: "Ranthambore National Park", lat: 26.0173, lng: 76.5026, cat: "Nature", cc: "IN", city: "Sawai Madhopur", tz: "Asia/Kolkata", tags: ["Scenic", "Hiking"], mins: 240, pri: 3, hours: daily(6, 18), st: ["WANT_TO_VISIT"] },
];

export const DEMO_TAG = "sample-data";

export async function loadDemo(userId: string) {
  if (await db.place.count({ where: { userId, origin: "DEMO" } })) return { loaded: false, reason: "Sample data already present" };
  const idByName = new Map<string, string>();
  for (const p of PLACES) {
    const loc = await upsertCountryCity(userId, p.cc, null, p.city, p.tz);
    const tags = await tagIds(userId, p.tags ?? []);
    const pl = await db.place.create({
      data: {
        userId, origin: "DEMO", name: p.n, normName: normaliseName(p.n), lat: p.lat, lng: p.lng, timezone: p.tz, categoryId: await categoryIdByName(userId, p.cat), cityId: loc.cityId, countryId: loc.countryId,
        statuses: p.st ?? ["WANT_TO_VISIT"], priority: p.pri ?? 3, visitMinutes: p.mins ?? 60, estCost: p.cost ?? null, costCurrency: p.cur ?? null, gOpeningHours: (p.hours as never) ?? undefined,
        tags: { create: tags.map((tagId) => ({ tagId })) }, notes: { create: { body: "Sample data — opening hours are illustrative, verify before travel." } },
      },
    });
    idByName.set(p.n, pl.id);
  }
  const col = async (name: string, description: string, names: string[]) => {
    const c = await db.collection.create({ data: { userId, name, description, isDemo: true, tags: ["sample"] } });
    await db.collectionPlace.createMany({ data: names.map((n, position) => ({ collectionId: c.id, placeId: idByName.get(n)!, position })) });
  };
  await col("Singapore Food Bucket List", "Hawker centres and food courts worth the queue.", ["Maxwell Food Centre", "Lau Pa Sat"]);
  await col("Japan Winter 2026", "Temples, markets and snow-dusted landmarks.", ["Senso-ji", "Meiji Jingu", "Tsukiji Outer Market", "Fushimi Inari Taisha", "Kinkaku-ji", "Arashiyama Bamboo Grove", "Nishiki Market"]);
  await col("Photography Spots", "Frames worth getting up early for.", ["Arashiyama Bamboo Grove", "Twelve Apostles", "Hawa Mahal", "Humayun's Tomb"]);
  await col("Golden Triangle (India)", "Delhi – Agra – Jaipur, plus Ranthambore.", ["Red Fort", "Humayun's Tomb", "Taj Mahal", "Agra Fort", "Amber Fort", "Hawa Mahal", "Ranthambore National Park"]);

  // Completed Singapore trip with visits + expenses + journal
  const sg = await createTrip(userId, { name: "Singapore Food Weekend", countryCode: "SG", cities: ["Singapore"], startDate: "2026-03-13", endDate: "2026-03-15", currency: "SGD", budget: 400, status: "COMPLETED" }, true);
  const sgVisits: [string, string, number, string][] = [
    ["Maxwell Food Centre", "2026-03-13", 5, "Sample entry: queued 20 minutes for chicken rice and it was worth it."],
    ["Gardens by the Bay", "2026-03-14", 5, "Sample entry: the evening light show from the Supertree Grove was the highlight."],
    ["Gardens by the Bay", "2026-03-15", 4, "Sample entry: second visit, explored the Cloud Forest dome this time."],
    ["Marina Bay Sands SkyPark", "2026-03-14", 4, "Sample entry: great views but busy at sunset."],
    ["Sultan Mosque", "2026-03-15", 4, "Sample entry: quiet morning walk around Kampong Glam."],
  ];
  for (const [n, d, rating, exp] of sgVisits) await db.visit.create({ data: { userId, placeId: idByName.get(n)!, tripId: sg.id, visitedAt: new Date(d + "T10:00:00Z"), rating, experience: exp, companions: ["Sample companion"] } });
  await db.journalEntry.create({ data: { userId, tripId: sg.id, countryCode: "SG", title: "Sample: Singapore in three meals", body: "Sample journal entry. Hawker breakfast, a long walk through Gardens by the Bay, and late-night supper at Lau Pa Sat.", entryDate: new Date("2026-03-15T12:00:00Z"), tags: [DEMO_TAG] } });
  const ex = (cat: "FOOD" | "ATTRACTION" | "TRANSPORT" | "ACCOMMODATION", description: string, amount: number, currency: string, rate: number, on: string, tripId: string) =>
    db.travelExpense.create({ data: { userId, tripId, category: cat, description, amount, currency, fxRate: rate, fxSource: "sample", amountHome: Math.round(amount * rate * 100) / 100, spentOn: new Date(on) } });
  await ex("ACCOMMODATION", "Hotel (2 nights)", 320, "SGD", 1, "2026-03-13", sg.id);
  await ex("FOOD", "Hawker meals", 62, "SGD", 1, "2026-03-14", sg.id);
  await ex("ATTRACTION", "Gardens by the Bay domes", 32, "SGD", 1, "2026-03-15", sg.id);
  await ex("TRANSPORT", "MRT top-up", 18, "SGD", 1, "2026-03-13", sg.id);

  // Upcoming Japan trip with a real itinerary
  const jp = await createTrip(userId, { name: "Japan Winter 2026", countryCode: "JP", cities: ["Tokyo", "Kyoto"], startDate: "2026-12-20", endDate: "2026-12-26", currency: "JPY", budget: 400000, travellers: 2, status: "UPCOMING" }, true);
  const days = await db.tripDay.findMany({ where: { tripId: jp.id }, orderBy: { dayNo: "asc" } });
  const plan: [number, string[]][] = [[1, ["Senso-ji", "Tokyo Skytree"]], [2, ["Tsukiji Outer Market", "Meiji Jingu"]], [5, ["Fushimi Inari Taisha", "Nishiki Market", "Kinkaku-ji"]], [6, ["Arashiyama Bamboo Grove"]]];
  for (const [dn, names] of plan) for (const n of names) await addStop(userId, jp.id, days.find((d) => d.dayNo === dn)!.id, { placeId: idByName.get(n)!, travelMode: "TRANSIT" }, { offline: true });
  await ex("FOOD", "Sample: Tsukiji breakfast", 6500, "JPY", 0.0089, "2026-12-21", jp.id);
  await db.flight.create({ data: { tripId: jp.id, airline: "Sample Air", number: "SA 123", origin: "SIN", destination: "HND", reference: "SAMPLE" } });
  await db.accommodation.create({ data: { tripId: jp.id, name: "Sample Hotel Asakusa", notes: "Sample data" } });

  // Planning India trip
  await createTrip(userId, { name: "India 7 Days", countryCode: "IN", cities: ["Delhi", "Agra", "Jaipur", "Sawai Madhopur"], startDate: "2027-02-10", endDate: "2027-02-16", currency: "INR", budget: 80000, status: "PLANNING" }, true);
  return { loaded: true, places: PLACES.length };
}

export async function removeDemo(userId: string) {
  const demoTrips = await db.trip.findMany({ where: { userId, isDemo: true }, select: { id: true } });
  const ids = demoTrips.map((t) => t.id);
  await db.travelExpense.deleteMany({ where: { userId, tripId: { in: ids } } });
  await db.journalEntry.deleteMany({ where: { userId, tags: { has: DEMO_TAG } } });
  await db.trip.deleteMany({ where: { userId, isDemo: true } });
  await db.collection.deleteMany({ where: { userId, isDemo: true } });
  const places = await db.place.deleteMany({ where: { userId, origin: "DEMO" } });
  // tidy now-empty geography created by the sample data
  await db.city.deleteMany({ where: { userId, places: { none: {} } } });
  await db.country.deleteMany({ where: { userId, places: { none: {} }, trips: { none: {} }, cities: { none: {} } } });
  return { removed: places.count };
}
