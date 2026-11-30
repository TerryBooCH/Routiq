import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { placeInclude, toDto } from "@/server/places";

const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export const GET = route(async ({ req, user }) => {
  const rows = (await db.place.findMany({ where: { userId: user.id }, include: placeInclude, orderBy: { name: "asc" } })).map(toDto);
  if (req.nextUrl.searchParams.get("format") === "json") return new Response(JSON.stringify(rows, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="routiq-places.json"' } });
  const head = ["name", "lat", "lng", "address", "category", "statuses", "tags", "city", "country", "google_place_id", "personal_rating", "url"];
  const csv = [head.join(","), ...rows.map((p) => [p.name, p.lat, p.lng, p.address, p.category?.name, p.statuses.join(";"), p.tags.join(";"), p.city, p.country, p.googlePlaceId, p.personalRating, `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`].map(esc).join(","))].join("\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="routiq-places.csv"' } });
});
