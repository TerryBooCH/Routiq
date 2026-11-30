import { getUser } from "@/lib/auth";
import { ExplorePage } from "@/components/explore/explore";

export const metadata = { title: "Explore" };
export default async function Home() {
  const u = await getUser();
  return <ExplorePage userName={u?.name ?? "traveller"} />;
}
