import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET() {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  return NextResponse.json({ id: u.id, email: u.email, name: u.name, isDemo: u.isDemo, homeCurrency: u.homeCurrency });
}
