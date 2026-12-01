import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parsePrefs } from "@/lib/prefs";
import { AppShell } from "@/components/shell/app-shell";
import { PrefsProvider } from "@/components/prefs";

export const dynamic = "force-dynamic";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  const trips = await db.tripPlan.findMany({ where: { userId: user.id }, select: { id: true, title: true, startDate: true, days: true, updatedAt: true }, orderBy: { updatedAt: "desc" } });
  return (
    <PrefsProvider initial={parsePrefs(user.prefs)} user={{ name: user.name, email: user.email }}>
      <AppShell trips={trips.map((t) => ({ id: t.id, title: t.title, startDate: t.startDate?.toISOString().slice(0, 10) ?? null, dayCount: Array.isArray(t.days) ? t.days.length : 0, updatedAt: t.updatedAt.toISOString() }))}>
        {children}
      </AppShell>
    </PrefsProvider>
  );
}
