import { NextRequest, NextResponse } from "next/server";
import { getUserId } from "@/lib/auth";
import { fetchPhoto, GoogleError } from "@/lib/google";

// Proxies Google photos on demand (server key stays private; nothing is stored).
export async function GET(req: NextRequest) {
  if (!(await getUserId())) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const { buf, type } = await fetchPhoto(req.nextUrl.searchParams.get("name") ?? "", Math.min(1200, Number(req.nextUrl.searchParams.get("w")) || 600));
    return new NextResponse(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return new NextResponse(e instanceof GoogleError ? e.message : "Photo unavailable", { status: e instanceof GoogleError ? e.status : 502 });
  }
}
