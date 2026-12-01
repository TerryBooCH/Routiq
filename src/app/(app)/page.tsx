import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { listTrips } from "@/server/trips";
import { HomeView } from "@/components/home/home-view";

export const metadata = { title: "Home" };
export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getUser();
  if (!user) redirect("/login"); // layout and page render in parallel, so check here too
  const trips = await listTrips(user.id);
  return <HomeView name={user.name} trips={trips} />;
}
