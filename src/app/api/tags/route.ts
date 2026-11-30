import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { SUGGESTED_TAGS } from "@/server/taxonomy";

export const GET = route(async ({ user }) => {
  const tags = await db.tag.findMany({ where: { userId: user.id }, include: { _count: { select: { places: true } } }, orderBy: { name: "asc" } });
  const have = new Set(tags.map((t) => t.name.toLowerCase()));
  return { tags: tags.map((t) => ({ id: t.id, name: t.name, count: t._count.places })), suggested: SUGGESTED_TAGS.filter((t) => !have.has(t.toLowerCase())) };
});
