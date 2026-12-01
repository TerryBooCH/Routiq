import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { db } from "@/lib/db";
import { parseDays, parseExtras } from "@/lib/itinerary";
import { parsePrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => {
  const plans = await db.tripPlan.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
  const data = {
    exportedAt: new Date().toISOString(),
    account: { name: user.name, email: user.email, prefs: parsePrefs(user.prefs) },
    trips: plans.map((p) => ({ title: p.title, startDate: p.startDate?.toISOString().slice(0, 10) ?? null, days: parseDays(p.days), extras: parseExtras(p.extras), createdAt: p.createdAt, updatedAt: p.updatedAt })),
  };
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="routiq-export-${new Date().toISOString().slice(0, 10)}.json"` },
  });
}, { limit: 20 });
