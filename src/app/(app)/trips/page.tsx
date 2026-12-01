import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { listTrips } from "@/server/trips";
import { TripsView } from "@/components/trips/trips-view";

export const metadata = { title: "Trips" };
export const dynamic = "force-dynamic";

export default async function TripsPage() {
  const user = await getUser();
  if (!user) redirect("/login");
  const trips = (await listTrips(user.id)).map(({ days: _d, extras: _e, ...t }) => t);
  return <TripsView trips={trips} />;
}
