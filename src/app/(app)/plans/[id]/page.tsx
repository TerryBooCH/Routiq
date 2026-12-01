import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseDays } from "@/lib/itinerary";
import { Editor } from "@/components/editor";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const { id } = await params;
  const p = user ? await db.tripPlan.findFirst({ where: { id, userId: user.id }, select: { title: true } }) : null;
  return { title: p?.title ?? "Itinerary" };
}

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) redirect("/login"); // layout and page render in parallel, so check here too
  const { id } = await params;
  const p = await db.tripPlan.findFirst({ where: { id, userId: user.id } });
  if (!p) notFound();
  return (
    <Editor
      initial={{
        id: p.id,
        title: p.title,
        startDate: p.startDate ? p.startDate.toISOString().slice(0, 10) : null,
        days: parseDays(p.days),
      }}
    />
  );
}
