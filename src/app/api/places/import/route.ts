import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { detectAndParse } from "@/server/import";
import { createPlace, findDuplicates, type PlaceInput } from "@/server/places";
import { googleConfigured, textSearch } from "@/lib/google";
import { gToInput } from "@/server/google-draft";
import { categoryIdByName } from "@/server/taxonomy";
import { statusEnum } from "@/server/places";

export const POST = route(async ({ req, user }) => {
  const i = await body(req, z.object({ content: z.string().max(8_000_000), filename: z.string().optional(), dryRun: z.boolean().optional(), tag: z.string().max(40).optional(), resolveWithGoogle: z.boolean().optional() }));
  let rows;
  try { rows = detectAndParse(i.content, i.filename); } catch { throw new HttpError(400, "Could not parse file. Supported: Google Takeout Saved Places (.json/.csv), JSON arrays, CSV with name,lat,lng columns."); }
  if (rows.length > 3000) throw new HttpError(413, "Too many rows (max 3000 per import)");
  const report = { total: rows.length, imported: 0, duplicates: [] as { name: string; matches: string[] }[], unresolved: [] as { name: string; reason: string }[], preview: [] as string[] };
  for (const r of rows) {
    let input: PlaceInput | null = null;
    if (r.lat != null && r.lng != null) {
      input = { name: r.name || `Place ${r.lat.toFixed(3)},${r.lng.toFixed(3)}`, lat: r.lat, lng: r.lng, address: r.address ?? null, googlePlaceId: r.googlePlaceId ?? null, countryCode: r.countryCode?.length === 2 ? r.countryCode : null, origin: "IMPORT" };
    } else if (i.resolveWithGoogle !== false && googleConfigured() && r.name) {
      try { const [g] = await textSearch(r.name, { pageSize: 1 }); if (g) input = { ...gToInput(g), origin: "IMPORT" }; } catch { /* reported below */ }
    }
    if (!input) { report.unresolved.push({ name: r.name, reason: r.lat == null ? (googleConfigured() ? "No coordinates and no Google match" : "No coordinates (configure a Google key to resolve by name)") : "Invalid" }); continue; }
    input.tags = [...(r.tags ?? []), ...(i.tag ? [i.tag] : [])];
    if (r.note) input.notes = r.note;
    if (r.category) input.categoryName = r.category;
    const st = r.status ? statusEnum.safeParse(r.status) : null;
    if (st?.success) input.statuses = [st.data];
    const dups = await findDuplicates(user.id, input);
    if (dups.length) { report.duplicates.push({ name: input.name, matches: dups.map((d) => d.name) }); continue; }
    if (i.dryRun) { report.preview.push(input.name); report.imported++; continue; }
    await createPlace(user.id, input, { force: true });
    report.imported++;
  }
  void categoryIdByName;
  return report;
}, { limit: 20 });
