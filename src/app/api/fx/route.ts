import { z } from "zod";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";

export const GET = route(async ({ user }) => db.exchangeRate.findMany({ where: { userId: user.id }, orderBy: { asOf: "desc" }, take: 100 }));
export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ base: z.string().length(3).transform((s) => s.toUpperCase()), quote: z.string().length(3).transform((s) => s.toUpperCase()), rate: z.number().positive() }));
  return Response.json(await db.exchangeRate.create({ data: { userId: user.id, ...i, source: "manual" } }), { status: 201 });
});
