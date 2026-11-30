import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { clearSession, hashPassword, setSession, verifyPassword } from "@/lib/auth";
import { errorResponse, HttpError } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { ensureDefaultCategories } from "./taxonomy";

const ip = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
const sameOrigin = (req: NextRequest) => {
  const o = req.headers.get("origin"); const h = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (o && h && new URL(o).host !== h) throw new HttpError(403, "Cross-origin request blocked");
};

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(10, "Password must be at least 10 characters").max(200),
});

export async function register(req: NextRequest) {
  try {
    sameOrigin(req);
    if (!(await rateLimit(`reg:${ip(req)}`, Number(process.env.RATE_LIMIT_REGISTER_PER_HOUR) || 10, 3600))) throw new HttpError(429, "Too many attempts. Try again later.");
    const input = registerSchema.parse(await req.json().catch(() => ({})));
    const count = await db.user.count({ where: { isDemo: false } });
    if (env.registrationDisabled && count > 0) throw new HttpError(403, "Registration is disabled on this instance");
    if (await db.user.findUnique({ where: { email: input.email } })) throw new HttpError(409, "An account with that email already exists");
    const user = await db.user.create({ data: { email: input.email, name: input.name, passwordHash: await hashPassword(input.password) } });
    await ensureDefaultCategories(user.id);
    await db.travelPreference.create({ data: { userId: user.id } });
    await setSession(user.id);
    return NextResponse.json({ id: user.id, email: user.email, name: user.name }, { status: 201 });
  } catch (e) { return errorResponse(e, req); }
}

const DUMMY_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO5xH0nQ7G7Zr0yU0F0hVvZ1q2m6t7b3u"; // equalises timing for unknown emails

export async function login(req: NextRequest) {
  try {
    sameOrigin(req);
    const input = z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(200) }).parse(await req.json().catch(() => ({})));
    if (!(await rateLimit(`login:${ip(req)}:${input.email}`, 8, 900))) throw new HttpError(429, "Too many login attempts. Try again in 15 minutes.");
    const user = await db.user.findUnique({ where: { email: input.email } });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, "Invalid email or password");
    await setSession(user.id);
    return NextResponse.json({ id: user.id, email: user.email, name: user.name });
  } catch (e) { return errorResponse(e, req); }
}

export async function logout(req: NextRequest) {
  try { sameOrigin(req); await clearSession(); return NextResponse.json({ ok: true }); } catch (e) { return errorResponse(e, req); }
}
