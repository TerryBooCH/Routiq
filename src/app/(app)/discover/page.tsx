import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { pickedCities } from "@/server/discover/picks";
import { DiscoverView } from "@/components/discover/discover-view";

export const metadata = { title: "Discover" };
export const dynamic = "force-dynamic";

export default async function DiscoverPage() {
  const user = await getUser();
  if (!user) redirect("/login");
  return <DiscoverView saved={await pickedCities(user.id)} />;
}
