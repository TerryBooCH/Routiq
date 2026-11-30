import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    const [{ postgis }] = await db.$queryRaw<{ postgis: string }[]>`SELECT PostGIS_Version() AS postgis`;
    return NextResponse.json({ status: "ok", db: "up", postgis });
  } catch {
    return NextResponse.json({ status: "error", db: "down" }, { status: 503 });
  }
}
