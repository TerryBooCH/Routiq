import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { Header } from "@/components/header";

export const dynamic = "force-dynamic";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  return (
    <>
      <Header name={user.name} />
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">{children}</main>
    </>
  );
}
