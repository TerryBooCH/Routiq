/**
 * Where Discover looks, all free:
 *   Tavily      web search, for travel guides and blogs (own key, 1,000 searches a month, no card)
 *   YouTube     videos from the past 12 months (own key, 100 searches a day, no card)
 *   Wikipedia   how often a place's article is read, its position and photo (no key)
 */
import { haystack, names, needles, normName, type Guide, type Video } from "@/lib/discover";

const UA = "Routiq/1.0 (personal trip planner; https://github.com/TerryBooCH/Routiq)";
const TAVILY = () => process.env.TAVILY_API || "https://api.tavily.com";
const YOUTUBE = () => process.env.YOUTUBE_API || "https://www.googleapis.com";
const COMMONS = () => process.env.COMMONS_API || "https://commons.wikimedia.org/w/api.php";
const WIKIPEDIA = () => process.env.WIKIPEDIA_API || "https://en.wikipedia.org/w/api.php";

/** A source that didn't answer, with a reason worth showing. */
export class SourceError extends Error {}

/* ------------------------------ guides ------------------------------ */

export type GuideDoc = Guide & { text: string };
const NOT_GUIDES = ["youtube.com", "tiktok.com", "instagram.com", "facebook.com", "pinterest.com", "x.com", "wikipedia.org", "wikivoyage.org", "amazon.com", "quora.com", "booking.com", "agoda.com"];

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

async function tavilyError(r: Response): Promise<SourceError> {
  const j = await r.json().catch(() => null) as { detail?: { error?: string } } | null;
  if (r.status === 401) return new SourceError("Tavily says this key isn't valid");
  if (r.status === 432 || r.status === 433) return new SourceError("this month's free web searches are used up");
  if (r.status === 429) return new SourceError("too many web searches at once, try again in a minute");
  return new SourceError(`web search answered ${r.status}${typeof j?.detail?.error === "string" ? `: ${j.detail.error.slice(0, 120)}` : ""}`);
}

/** Up to 10 travel guides, one per website, with their full text. One search. */
export async function findGuides(key: string, query: string): Promise<GuideDoc[]> {
  const r = await fetch(`${TAVILY()}/search`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, search_depth: "basic", topic: "general", max_results: 16, include_raw_content: "markdown", exclude_domains: NOT_GUIDES }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!r.ok) throw await tavilyError(r);
  const j = await r.json() as { results?: { title?: string; url?: string; content?: string; raw_content?: string | null }[] };
  const seen = new Set<string>();
  const docs = (j.results ?? []).flatMap((x) => {
    const url = x.url ?? "", h = host(url);
    if (!/^https?:/.test(url) || !h || seen.has(h)) return [];
    seen.add(h);
    return [{ title: (x.title ?? h).trim().slice(0, 200) || h, url, text: (x.raw_content || x.content || "").slice(0, 60_000) }];
  });
  // a guide counts once its text can be read; a two-line snippet can't fairly say "doesn't mention it"
  const full = docs.filter((d) => d.text.length >= 600);
  return (full.length >= 3 ? full : docs).slice(0, 10);
}

/** Free check (no search used): does the key work, and how much of the month is left? */
export async function checkTavily(key: string): Promise<{ ok: boolean; note: string }> {
  try {
    const r = await fetch(`${TAVILY()}/usage`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { ok: false, note: (await tavilyError(r)).message };
    const j = await r.json() as { account?: { plan_usage?: number; plan_limit?: number } };
    const used = j.account?.plan_usage, limit = j.account?.plan_limit;
    return { ok: true, note: used != null && limit ? `works, ${Math.max(0, limit - used).toLocaleString("en")} of ${limit.toLocaleString("en")} searches left this month` : "works" };
  } catch { return { ok: false, note: "couldn't reach Tavily" }; }
}

/* ------------------------------ videos ------------------------------ */

export type Chapter = { at: number; text: string };
export type VideoDoc = Omit<Video, "at"> & { id: string; description: string; tags: string[]; chapters: Chapter[] };

/** "4:12 Dotonbori", "[1:02:05] - Osaka Castle", "Shinsekai 7:40" → where each part of a video starts. */
export function parseChapters(description: string): Chapter[] {
  const out: Chapter[] = [];
  const T = "(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})";
  const lead = new RegExp(`^[\\s\\-–—•*]*[\\[(]?${T}[\\])]?\\s*(?:[-–—:|~]\\s*(?:(?:\\d{1,2}:)?\\d{1,2}:\\d{2})?\\s*)?(.+)$`), trail = new RegExp(`^(.+?)[\\s\\-–—:|]*[\\[(]?${T}[\\])]?\\s*$`);
  for (const line of description.split(/\r?\n/)) {
    let m = lead.exec(line), text = m?.[4];
    if (m) out.push({ at: secs(m[1], m[2], m[3]), text: text!.trim() });
    else if ((m = trail.exec(line))) { text = m[1]; out.push({ at: secs(m[2], m[3], m[4]), text: text.trim() }); }
  }
  return out.filter((c) => c.text.length <= 200);
}
const secs = (h: string | undefined, m: string, s: string) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);

async function youtubeError(r: Response): Promise<SourceError> {
  const j = await r.json().catch(() => null) as { error?: { message?: string; errors?: { reason?: string }[]; status?: string } } | null;
  const reason = j?.error?.errors?.[0]?.reason ?? "";
  if (/quota|rateLimit/i.test(reason) || r.status === 429) return new SourceError("today's free YouTube searches are used up; they reset at 4pm Singapore time");
  if (/keyInvalid|badRequest/i.test(reason) || (r.status === 400 && /key/i.test(j?.error?.message ?? ""))) return new SourceError("Google says this YouTube key isn't valid");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(`${reason} ${j?.error?.message ?? ""}`)) return new SourceError("\"YouTube Data API v3\" isn't switched on for this key's project");
  return new SourceError(`YouTube answered ${r.status}${j?.error?.message ? `: ${j.error.message.replace(/<[^>]+>/g, "").slice(0, 140)}` : ""}`);
}

async function yt(path: string, key: string, params: Record<string, string>): Promise<unknown> {
  const u = new URL(`/youtube/v3/${path}`, YOUTUBE());
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u.toString(), { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw await youtubeError(r);
  return r.json();
}

type YtVideo = { id: string; snippet?: { title?: string; description?: string; channelTitle?: string; tags?: string[] }; statistics?: { viewCount?: string } };
export async function videosById(key: string, ids: string[]): Promise<VideoDoc[]> {
  if (!ids.length) return [];
  const j = await yt("videos", key, { part: "snippet,statistics", id: ids.slice(0, 50).join(","), maxResults: "50" }) as { items?: YtVideo[] };
  return (j.items ?? []).map((v) => {
    const description = (v.snippet?.description ?? "").slice(0, 6000);
    return {
      id: v.id, title: (v.snippet?.title ?? "").slice(0, 200), url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`, channel: (v.snippet?.channelTitle ?? "").slice(0, 100),
      views: Number(v.statistics?.viewCount ?? 0) || 0, description, tags: (v.snippet?.tags ?? []).slice(0, 40), chapters: parseChapters(description),
    };
  });
}

/** Up to 50 videos about `query` from the past 12 months, with their full descriptions. One search. */
export async function findVideos(key: string, query: string, now = new Date()): Promise<VideoDoc[]> {
  const since = new Date(now); since.setUTCFullYear(since.getUTCFullYear() - 1); since.setUTCHours(0, 0, 0, 0);
  const j = await yt("search", key, { part: "snippet", type: "video", maxResults: "50", order: "relevance", q: query, publishedAfter: since.toISOString().replace(/\.\d+Z$/, "Z") }) as { items?: { id?: { videoId?: string } }[] };
  return videosById(key, [...new Set((j.items ?? []).flatMap((x) => (x.id?.videoId ? [x.id.videoId] : [])))]);
}

/** Cheap check (no search used). */
export async function checkYoutube(key: string): Promise<{ ok: boolean; note: string }> {
  try { await yt("videos", key, { part: "id", id: "jNQXAC9IVRw" }); return { ok: true, note: "works" }; }
  catch (e) { return { ok: false, note: e instanceof SourceError ? e.message : "couldn't reach YouTube" }; }
}

/* ----------------------------- Wikipedia ----------------------------- */

export type WikiFact = { title: string; url: string; views: number; lat: number | null; lng: number | null; photo: string | null };
type WikiPage = {
  title: string; missing?: boolean; fullurl?: string; thumbnail?: { source: string }; pageprops?: Record<string, string>;
  coordinates?: { lat: number; lon: number }[]; pageviews?: Record<string, number | null>;
};
type WikiAnswer = { continue?: Record<string, string>; query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages?: WikiPage[] } };

/** Reads in the past 30 days, position and photo for each article title that exists (keyed by the title asked for). */
export async function wikiFacts(titles: string[]): Promise<Map<string, WikiFact>> {
  const out = new Map<string, WikiFact>();
  const want = [...new Set(titles.map((t) => t.trim()).filter((t) => t && !/[|#<>[\]{}]/.test(t)))];
  for (let i = 0; i < want.length; i += 20) {
    const batch = want.slice(i, i + 20);
    const pages = new Map<string, WikiPage>(), moved = new Map<string, string>();
    let more: Record<string, string> | undefined = {};
    // long answers come in parts ("continue"), each filling in more of the same pages
    for (let part = 0; more && part < 10; part++) {
      const u = new URL(WIKIPEDIA());
      const params = { action: "query", format: "json", formatversion: "2", origin: "*", redirects: "1", prop: "pageviews|pageimages|coordinates|info|pageprops", pvipdays: "30", piprop: "thumbnail", pithumbsize: "480", pilimit: "50", colimit: "50", inprop: "url", ppprop: "disambiguation", titles: batch.join("|"), ...more };
      for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      const r = await fetch(u.toString(), { headers: { "user-agent": UA, "api-user-agent": UA }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new SourceError(`Wikipedia answered ${r.status}`);
      const j = await r.json() as WikiAnswer;
      for (const m of [...(j.query?.normalized ?? []), ...(j.query?.redirects ?? [])]) moved.set(m.from, m.to);
      for (const p of j.query?.pages ?? []) {
        const was = pages.get(p.title);
        pages.set(p.title, { ...was, ...p, pageviews: { ...was?.pageviews, ...p.pageviews } });
      }
      more = j.continue;
    }
    for (const asked of batch) {
      let t = asked;
      for (let hop = 0; hop < 4 && moved.has(t); hop++) t = moved.get(t)!;
      const p = pages.get(t);
      if (!p || p.missing || (p.pageprops && "disambiguation" in p.pageprops)) continue;
      const c = p.coordinates?.[0];
      const src = p.thumbnail?.source;
      out.set(asked, {
        title: p.title, url: p.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
        views: Object.values(p.pageviews ?? {}).reduce<number>((s, v) => s + (v ?? 0), 0),
        lat: c ? c.lat : null, lng: c ? c.lon : null, photo: src && !/\.svg(\.png)?$/i.test(src) ? src : null,
      });
    }
  }
  return out;
}

/* ------------------------- Wikimedia Commons ------------------------- */

export type CommonsFile = { title: string; index?: number; imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; mime?: string }[] };

/**
 * The first photo whose file name says it's this place. A one-word name ("Mizuno") is also a surname or a brand,
 * so then the file name has to name the city too.
 */
export function pickPhoto(files: CommonsFile[], place: { name: string; local: string; aliases: string[] }, city: string): { url: string; page: string } | null {
  const own = needles([place.name, place.local, ...place.aliases], [city]), inCity = needles([city]);
  const plain = normName(place.name).split(" ").length < 2;
  for (const f of [...files].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const i = f.imageinfo?.[0], h = haystack(f.title.replace(/^File:/i, "").replace(/\.\w+$/, "").replace(/_/g, " "));
    if (!i?.thumburl || !i.descriptionurl || !/^image\/(jpeg|png|webp)$/.test(i.mime ?? "") || !names(h, own) || (plain && !names(h, inCity))) continue;
    if (/\b(logo|map|menu|icon|diagram|plan)\b/i.test(f.title)) continue;
    return { url: i.thumburl, page: i.descriptionurl };
  }
  return null;
}

/** Photos for places Wikipedia has none of: mostly restaurants and shops. Index-aligned; null = none found (or no time left). */
export async function commonsPhotos(places: { name: string; local: string; aliases: string[] }[], city: string, deadlineMs = 9_000): Promise<({ url: string; page: string } | null)[]> {
  const out: ({ url: string; page: string } | null)[] = places.map(() => null);
  const until = Date.now() + deadlineMs;
  let next = 0;
  const worker = async () => {
    while (next < places.length && Date.now() < until) {
      const i = next++, p = places[i];
      try {
        const u = new URL(COMMONS());
        const params = { action: "query", format: "json", formatversion: "2", origin: "*", generator: "search", gsrnamespace: "6", gsrlimit: "8", gsrsearch: `"${p.name.replace(/"/g, "")}" ${city} filetype:bitmap`, prop: "imageinfo", iiprop: "url|mime", iiurlwidth: "480" };
        for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
        const r = await fetch(u.toString(), { headers: { "user-agent": UA, "api-user-agent": UA }, signal: AbortSignal.timeout(6_000) });
        if (r.ok) out[i] = pickPhoto(((await r.json()) as { query?: { pages?: CommonsFile[] } }).query?.pages ?? [], p, city);
      } catch { /* a missing photo is no reason to fail the ranking */ }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}
