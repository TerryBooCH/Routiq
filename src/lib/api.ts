import { NextRequest, NextResponse } from "next/server";
import { z, ZodError, ZodType } from "zod";
import { getUser } from "./auth";
import { log } from "./log";
import { rateLimit } from "./rate-limit";
import type { User } from "@prisma/client";

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

type Ctx<P> = { user: User; req: NextRequest; params: P };
type Handler<P> = (c: Ctx<P>) => Promise<unknown> | unknown;

/** Wraps a route: auth, same-origin CSRF check for mutations, rate limiting, error mapping. */
export function route<P = Record<string, string>>(handler: Handler<P>, opts: { limit?: number } = {}) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertSameOrigin(req);
      const user = await getUser();
      if (!user) throw new HttpError(401, "Not authenticated");
      const ok = await rateLimit(opts.limit ? `api:${user.id}:${req.nextUrl.pathname}` : `api:${user.id}`, opts.limit ?? 600, 60);
      if (!ok) throw new HttpError(429, "Too many requests");
      const result = await handler({ user, req, params: await ctx.params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e, req);
    }
  };
}

/** CSRF guard for mutating requests: the browser's Origin must match the host we were reached on. */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!origin || !host) return;
  let originHost: string | null = null;
  try { originHost = new URL(origin).host; } catch { /* "null" or malformed origin */ }
  if (originHost !== host) throw new HttpError(403, "Cross-origin request blocked");
}

export function errorResponse(e: unknown, req?: NextRequest) {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
  if (e instanceof ZodError) {
    return NextResponse.json({ error: "Validation failed", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  }
  log("error", "unhandled", { path: req?.nextUrl.pathname, err: e instanceof Error ? e.message : String(e) });
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try { json = await req.json(); } catch { throw new HttpError(400, "Invalid JSON body"); }
  return schema.parse(json);
}

export function query<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams));
}

export { z };
