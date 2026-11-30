import { parseGoogleMapsUrl } from "@/lib/gmaps-url";

export type ImportRow = {
  name: string; lat?: number; lng?: number; address?: string; note?: string; url?: string; tags?: string[];
  countryCode?: string; googlePlaceId?: string; category?: string; status?: string;
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const num = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "")); return Number.isFinite(n) ? n : undefined; };

export function rowsFromCsv(text: string): ImportRow[] {
  const [head, ...rest] = parseCsv(text);
  if (!head) return [];
  const idx = (...names: string[]) => head.findIndex((h) => names.includes(h.trim().toLowerCase()));
  const iName = idx("name", "title"), iLat = idx("lat", "latitude"), iLng = idx("lng", "lon", "longitude"), iUrl = idx("url", "google maps url", "maps url");
  const iAddr = idx("address"), iNote = idx("note", "notes", "comment"), iTags = idx("tags", "tag"), iCat = idx("category"), iCc = idx("country code", "country_code"), iStatus = idx("status");
  return rest.map((r) => {
    const url = iUrl >= 0 ? r[iUrl]?.trim() : undefined;
    const parsed = url ? parseGoogleMapsUrl(url) : null;
    const name = (iName >= 0 ? r[iName]?.trim() : "") || parsed?.name || "";
    return {
      name, lat: num(r[iLat]) ?? parsed?.lat, lng: num(r[iLng]) ?? parsed?.lng, address: r[iAddr]?.trim() || undefined,
      note: [r[iNote]?.trim()].filter(Boolean).join("\n") || undefined, url, googlePlaceId: parsed?.placeId,
      tags: iTags >= 0 && r[iTags] ? r[iTags].split(/[;|]/).map((t) => t.trim()).filter(Boolean) : undefined,
      category: iCat >= 0 ? r[iCat]?.trim() || undefined : undefined, countryCode: iCc >= 0 ? r[iCc]?.trim() || undefined : undefined,
      status: iStatus >= 0 ? r[iStatus]?.trim().toUpperCase().replace(/\s+/g, "_") || undefined : undefined,
    };
  }).filter((r) => r.name || r.lat != null);
}

/** Accepts Google Takeout "Saved Places.json" (GeoJSON), a plain array, or {places:[...]}. */
export function rowsFromJson(text: string): ImportRow[] {
  const j = JSON.parse(text);
  if (j && j.type === "FeatureCollection" && Array.isArray(j.features)) {
    return j.features.map((f: any): ImportRow => {
      const p = f.properties ?? {}; const loc = p.Location ?? p.location ?? {};
      const g = loc["Geo Coordinates"] ?? {};
      const coords = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates : [];
      const url = p.google_maps_url ?? p["Google Maps URL"];
      const parsed = url ? parseGoogleMapsUrl(url) : null;
      let lat = num(g.Latitude) ?? num(coords[1]) ?? parsed?.lat; let lng = num(g.Longitude) ?? num(coords[0]) ?? parsed?.lng;
      if (lat === 0 && lng === 0) { lat = parsed?.lat; lng = parsed?.lng; } // Takeout writes 0,0 for unresolved entries
      return { name: String(p.Title ?? p.title ?? loc["Business Name"] ?? parsed?.name ?? "").trim(), lat, lng, address: loc.Address, url, googlePlaceId: parsed?.placeId, countryCode: loc["Country Code"], note: p.Comment ?? p.Note };
    }).filter((r: ImportRow) => r.name);
  }
  const arr = Array.isArray(j) ? j : j.places ?? [];
  return arr.map((p: any): ImportRow => {
    const url = p.url ?? p.googleMapsUrl; const parsed = url ? parseGoogleMapsUrl(url) : null;
    return {
      name: String(p.name ?? p.title ?? parsed?.name ?? "").trim(), lat: num(p.lat ?? p.latitude) ?? parsed?.lat, lng: num(p.lng ?? p.lon ?? p.longitude) ?? parsed?.lng,
      address: p.address, note: p.note ?? p.notes, url, googlePlaceId: p.googlePlaceId ?? parsed?.placeId, tags: Array.isArray(p.tags) ? p.tags.map(String) : undefined,
      category: p.category, countryCode: p.countryCode, status: p.status,
    };
  }).filter((r: ImportRow) => r.name);
}

export function detectAndParse(text: string, filename = ""): ImportRow[] {
  const t = text.trimStart();
  if (filename.endsWith(".json") || filename.endsWith(".geojson") || t.startsWith("{") || t.startsWith("[")) return rowsFromJson(text);
  return rowsFromCsv(text);
}
