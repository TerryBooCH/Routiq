import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseDays, parseExtras } from "@/lib/itinerary";
import { TripEditor } from "@/components/trip/trip-editor";
import { aiAvailable } from "@/server/ai";

export const dynamic = "force-dynamic";
const TABS = ["itinerary", "costs", "todo", "lists"] as const; // an old ?tab=transport link opens the itinerary

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const { id } = await params;
  const p = user ? await db.tripPlan.findFirst({ where: { id, userId: user.id }, select: { title: true } }) : null;
  return { title: p?.title ?? "Trip" };
}

export default async function TripPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const user = await getUser();
  if (!user) redirect("/login"); // layout and page render in parallel, so check here too
  const { id } = await params;
  const { tab } = await searchParams;
  const p = await db.tripPlan.findFirst({ where: { id, userId: user.id } });
  if (!p) notFound();
  return (
    <TripEditor
      key={p.id}
      fareLookup={aiAvailable(user.ai)}
      shareToken={p.shareToken}
      initialUpdatedAt={p.updatedAt.toISOString()}
      id={p.id}
      initialTab={(TABS as readonly string[]).includes(tab ?? "") ? (tab as (typeof TABS)[number]) : "itinerary"}
      initial={{ title: p.title, startDate: p.startDate ? p.startDate.toISOString().slice(0, 10) : null, days: parseDays(p.days), extras: parseExtras(p.extras) }}
    />
  );
}
