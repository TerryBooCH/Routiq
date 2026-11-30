import { db } from "@/lib/db";
import { route } from "@/lib/api";

// Markdown export of all journal entries + visit notes (chronological).
export const GET = route(async ({ user, req }) => {
  const [entries, visits] = await Promise.all([
    db.journalEntry.findMany({ where: { userId: user.id }, orderBy: { entryDate: "asc" } }),
    db.visit.findMany({ where: { userId: user.id }, orderBy: { visitedAt: "asc" }, include: { place: { select: { name: true } } } }),
  ]);
  const items = [
    ...entries.map((e) => ({ at: e.entryDate, md: `## ${e.title}\n*${e.entryDate.toISOString().slice(0, 10)}*${e.tags.length ? " · " + e.tags.map((t) => "#" + t.replace(/\s+/g, "")).join(" ") : ""}\n\n${e.body}\n` })),
    ...visits.map((v) => ({ at: v.visitedAt, md: `## Visit: ${v.place.name}\n*${v.visitedAt.toISOString().slice(0, 10)}*${v.rating ? ` · ${"★".repeat(v.rating)}` : ""}${v.companions.length ? ` · with ${v.companions.join(", ")}` : ""}\n\n${v.experience ?? ""}\n${v.highlights ? `\n**Highlights:** ${v.highlights}\n` : ""}${v.remember ? `\n**Remember:** ${v.remember}\n` : ""}` })),
  ].sort((a, b) => +a.at - +b.at);
  const md = `# Routiq travel journal\n\n${items.map((i) => i.md).join("\n")}`;
  if (req.nextUrl.searchParams.get("format") === "json") return new Response(JSON.stringify({ entries, visits }, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="routiq-journal.json"' } });
  return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="routiq-journal.md"' } });
});
