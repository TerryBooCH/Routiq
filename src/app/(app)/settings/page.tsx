import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { SettingsView } from "@/components/settings-view";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getUser();
  if (!user) redirect("/login");
  return <SettingsView />;
}
