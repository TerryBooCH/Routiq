/**
 * Free, keyless place information from Wikivoyage (prices, hours, closing days), used to ground price
 * lookups when AI web search isn't available on the user's keys.
 *
 * Wikivoyage city/district pages list places as templates, e.g.
 *   * {{see | name=Nagoya Castle | alt=名古屋城 | hours=9AM-4:30PM, closed Dec 29-Jan 1 | price=¥500 | content=...}}
 * We search for each place, fetch the matching pages' wikitext in one request, pull out the listings and
 * match them to the place by name. Pages are remembered for a day.
 */
import { log } from "@/lib/log";

const API = () => process.env.WIKIVOYAGE_API || "https://en.wikivoyage.org/w/api.php";
const UA = "Routiq/1.0 (personal trip planner; https://github.com/TerryBooCH/Routiq)";
const PAGE_TTL_MS = 24 * 3600_000;

export type Listing = { type: string; name: string; alt: string; price: string; hours: string; content: string; page: string; address: string; lat: number | null; lng: number | null; /** Wikipedia article title, "" if none */ wiki: string; /** Commons file name, "" if none */ image: string };

export const pageUrl = (title: string) => `https://en.wikivoyage.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}`;

async function call(params: Record<string, string>): Promise<unknown> {
  const u = new URL(API());
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", origin: "*", ...params })) u.searchParams.set(k, v);
  const r = await fetch(u.toString(), { headers: { "user-agent": UA, "api-user-agent": UA }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`wikivoyage ${r.status}`);
  return r.json();
}

/** Page titles whose text mentions `q`, best first. */
export async function search(q: string, limit = 3): Promise<string[]> {
  const j = await call({ action: "query", list: "search", srsearch: q, srlimit: String(limit), srnamespace: "0", srprop: "" }) as { query?: { search?: { title: string }[] } };
  return (j.query?.search ?? []).map((s) => s.title);
}

const pageCache = new Map<string, { at: number; listings: Listing[] }>();

/** Listings on each page (one request for up to 20 pages). */
export async function listingsOn(titles: string[]): Promise<Listing[]> {
  const now = Date.now();
  const want = [...new Set(titles)].filter((t) => !(pageCache.get(t)?.at ?? 0) || now - pageCache.get(t)!.at > PAGE_TTL_MS).slice(0, 20);
  if (want.length) {
    const j = await call({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", titles: want.join("|") }) as {
      query?: { pages?: { title: string; missing?: boolean; revisions?: { slots?: { main?: { content?: string } } }[] }[]; redirects?: { from: string; to: string }[] };
    };
    const got = new Map<string, Listing[]>();
    for (const p of j.query?.pages ?? []) got.set(p.title, p.missing ? [] : parseListings(p.revisions?.[0]?.slots?.main?.content ?? "", p.title));
    for (const r of j.query?.redirects ?? []) if (got.has(r.to)) got.set(r.from, got.get(r.to)!);
    for (const t of want) pageCache.set(t, { at: now, listings: got.get(t) ?? [] });
  }
  return [...new Set(titles)].flatMap((t) => pageCache.get(t)?.listings ?? []);
}

const LISTING = /\{\{\s*(see|do|listing|buy|eat|drink|marker|vcard)\s*\|/gi;

/** Pull {{see|...}}-style listings out of wikitext. */
export function parseListings(wikitext: string, page: string): Listing[] {
  const out: Listing[] = [];
  LISTING.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = LISTING.exec(wikitext))) {
    // find the matching }} (templates and links can nest)
    let depth = 0, i = m.index, end = -1;
    for (; i < wikitext.length - 1; i++) {
      const two = wikitext.slice(i, i + 2);
      if (two === "{{" || two === "[[") { depth++; i++; continue; }
      if (two === "}}" || two === "]]") { depth--; i++; if (depth === 0) { end = i + 1; break; } continue; }
    }
    if (end < 0) break;
    const body = wikitext.slice(m.index + 2, end - 2);
    LISTING.lastIndex = end;
    const params = splitParams(body);
    const name = clean(params.name ?? "");
    if (!name) continue;
    const type = (m[1].toLowerCase() === "listing" || m[1].toLowerCase() === "marker" || m[1].toLowerCase() === "vcard" ? (params.type ?? "").toLowerCase() : m[1].toLowerCase()) || "listing";
    const lat = Number(params.lat), lng = Number(params.long ?? params.lon);
    const coords = params.lat && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
    out.push({
      type, name, alt: clean(params.alt ?? ""), price: clean(params.price ?? ""), hours: clean(params.hours ?? ""), content: clean(params.content ?? "").slice(0, 400), page,
      address: clean(params.address ?? ""), lat: coords ? lat : null, lng: coords ? lng : null,
      wiki: clean(params.wikipedia ?? "").replace(/_/g, " "), image: clean(params.image ?? "").replace(/^(File|Image):/i, "").replace(/_/g, " "),
    });
  }
  return out;
}

function splitParams(body: string): Record<string, string> {
  const parts: string[] = [];
  let depth = 0, cur = "";
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; cur += two; i++; continue; }
    if (two === "}}" || two === "]]") { depth--; cur += two; i++; continue; }
    if (body[i] === "|" && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += body[i];
  }
  parts.push(cur);
  const out: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) out[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
  }
  return out;
}

/** Wikitext → plain text: [[a|b]] → b, {{...}} dropped, '' and <tags> removed. */
function clean(s: string): string {
  return s
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/'{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ")
  .filter((w) => w && !["the", "of", "and", "a", "at", "in", "to", "visit", "go"].includes(w));

/** How well a listing name matches a place name, 0..1. */
export function matchScore(place: string, name: string): number {
  const a = words(place), b = words(name);
  if (!a.length || !b.length) return 0;
  const A = a.join(" "), B = b.join(" ");
  if (A === B) return 1;
  if (A.includes(B) || B.includes(A)) return 0.9;
  const shared = a.filter((w) => b.includes(w)).length;
  return shared / Math.max(a.length, b.length);
}

/** The best matching listings for each place (index-aligned with `places`). Never throws. */
export async function listingsFor(places: string[], city: string): Promise<Listing[][]> {
  try {
    const queries = places.map((p) => (city ? `${p} ${city}` : p));
    const found = await Promise.all(queries.map((q) => search(q, 2).catch(() => [] as string[])));
    const cityPage = city ? await search(city, 1).catch(() => [] as string[]) : [];
    const listings = await listingsOn([...cityPage, ...found.flat()]);
    return places.map((p) => listings
      .map((l) => ({ l, s: Math.max(matchScore(p, l.name), l.alt ? matchScore(p, l.alt) : 0) }))
      .filter((x) => x.s >= 0.6)
      .sort((x, y) => y.s - x.s)
      .filter((x, i, arr) => arr.findIndex((z) => z.l.name === x.l.name) === i)
      .slice(0, 2).map((x) => x.l));
  } catch (e) {
    log("warn", "wikivoyage lookup failed", { err: e instanceof Error ? e.message : String(e) });
    return places.map(() => []);
  }
}

export const describeListing = (l: Listing) =>
  [`${l.name}${l.alt ? ` (${l.alt})` : ""}`, l.price && `price: ${l.price}`, l.hours && `hours: ${l.hours}`, l.content && l.content.slice(0, 240)].filter(Boolean).join(" — ");

/** Pages about a city: the city page and its district pages ("Osaka/Kita", ...). */
export async function cityPages(city: string): Promise<string[]> {
  try {
    const [top] = await search(city, 1);
    if (!top) return [];
    const base = top.split("/")[0];
    const j = await call({ action: "query", list: "allpages", apprefix: `${base}/`, aplimit: "15", apnamespace: "0" }) as { query?: { allpages?: { title: string }[] } };
    return [base, ...(j.query?.allpages ?? []).map((p) => p.title)];
  } catch { return []; }
}

/** Everything Wikivoyage lists for a city of the given kinds ("see", "do", "buy", ...). Throws on network trouble. */
export async function cityListings(city: string, types: string[]): Promise<{ listings: Listing[]; page: string }> {
  const pages = await cityPages(city);
  if (!pages.length) return { listings: [], page: "" };
  return { listings: (await listingsOn(pages)).filter((l) => types.includes(l.type)), page: pages[0] };
}

/** Restaurants, cafés and bars Wikivoyage lists for a city (with map positions where given). Never throws. */
export async function eatListings(city: string): Promise<Listing[]> {
  try {
    const pages = await cityPages(city);
    if (!pages.length) return [];
    return (await listingsOn(pages)).filter((l) => l.type === "eat" || l.type === "drink");
  } catch (e) {
    log("warn", "wikivoyage eat listings failed", { city, err: e instanceof Error ? e.message : String(e) });
    return [];
  }
}
