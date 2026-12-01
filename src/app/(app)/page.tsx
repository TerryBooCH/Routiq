import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PlanList } from "@/components/plan-list";

export const metadata = { title: "My itineraries" };
export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getUser();
  if (!user) redirect("/login"); // layout and page render in parallel, so check here too
  const plans = await db.tripPlan.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, startDate: true, days: true, updatedAt: true },
  });
  return (
    <PlanList
      plans={plans.map((p) => {
        const days = Array.isArray(p.days) ? (p.days as { city?: string }[]) : [];
        const cities = [...new Set(days.map((d) => d?.city?.trim()).filter(Boolean))] as string[];
        return {
          id: p.id, title: p.title, dayCount: days.length, cities,
          startDate: p.startDate ? p.startDate.toISOString().slice(0, 10) : null,
          updatedAt: p.updatedAt.toISOString(),
        };
      })}
    />
  );
}
