import { readFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getUserId } from "@/lib/auth";
import { UPLOAD_DIR } from "@/lib/uploads";

// Personal uploads are only served to their owner (never via public/static URLs).
export async function GET(_req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const uid = await getUserId();
  const { path: parts } = await ctx.params;
  if (!uid || parts[0] !== uid || parts.some((p) => p.includes("..") || p.includes("/") || p.includes("\\"))) return new NextResponse("Not found", { status: 404 });
  try {
    const buf = await readFile(path.join(UPLOAD_DIR(), ...parts));
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch { return new NextResponse("Not found", { status: 404 }); }
}
