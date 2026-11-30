import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route(async ({ user }) => db.aiConversation.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, title: true, createdAt: true } }));
export const POST = route(async ({ user }) => Response.json(await db.aiConversation.create({ data: { userId: user.id } }), { status: 201 }));
