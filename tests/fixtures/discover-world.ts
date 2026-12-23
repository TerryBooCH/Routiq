/** A small pretend internet for Discover's tests: Osaka and Japan as each outside service would describe them. */
type Spot = { name: string; local?: string; cat: "see" | "eat" | "buy"; lat: number; lng: number; area: string; blurb: string; guides: number; videos: number; views?: number; voyage?: boolean; alias?: string; city?: string };
export const SPOTS: Spot[] = [
  { name: "Dotonbori", local: "道頓堀", cat: "see", lat: 34.6687, lng: 135.5013, area: "Namba", blurb: "Neon canal street, best after dark", guides: 9, videos: 31, views: 21000, voyage: true, alias: "Dotombori" },
  { name: "Osaka Castle", local: "大阪城", cat: "see", lat: 34.6873, lng: 135.5262, area: "Chuo", blurb: "Rebuilt keep in a big moat park", guides: 10, videos: 24, views: 52000, voyage: true },
  { name: "Universal Studios Japan", cat: "see", lat: 34.6654, lng: 135.4323, area: "Bay Area", blurb: "Theme park, needs a full day", guides: 9, videos: 22, views: 98000, voyage: true, alias: "USJ" },
  { name: "Umeda Sky Building", cat: "see", lat: 34.7053, lng: 135.4896, area: "Umeda", blurb: "Open-air deck between two towers", guides: 8, videos: 19, views: 7000, voyage: true },
  { name: "Shinsekai", local: "新世界", cat: "see", lat: 34.6525, lng: 135.5063, area: "Tennoji", blurb: "Old-school streets under a tower", guides: 7, videos: 20, views: 6500, voyage: true },
  { name: "Grand Green Osaka", cat: "see", lat: 34.705, lng: 135.4945, area: "Umeda", blurb: "New park beside Osaka Station", guides: 1, videos: 27, voyage: false },
  { name: "Osaka Aquarium Kaiyukan", cat: "see", lat: 34.6545, lng: 135.429, area: "Bay Area", blurb: "Whale sharks in a giant tank", guides: 7, videos: 12, views: 11000, voyage: true, alias: "Kaiyukan" },
  { name: "teamLab Botanical Garden", cat: "see", lat: 34.61, lng: 135.522, area: "Nagai", blurb: "Light art in a garden, night only", guides: 2, videos: 15 },
  { name: "Sumiyoshi Taisha", local: "住吉大社", cat: "see", lat: 34.6126, lng: 135.493, area: "Sumiyoshi", blurb: "Quiet shrine with a red arched bridge", guides: 6, videos: 4, views: 5200, voyage: true },
  { name: "Kuromon Ichiba Market", local: "黒門市場", cat: "eat", lat: 34.6654, lng: 135.5064, area: "Nippombashi", blurb: "Covered market for grilled seafood", guides: 9, videos: 26, views: 3900, voyage: true, alias: "Kuromon Market" },
  { name: "Takoyaki Wanaka", cat: "eat", lat: 34.665, lng: 135.5035, area: "Namba", blurb: "Crisp takoyaki by the cookware street", guides: 4, videos: 21, alias: "Wanaka" },
  { name: "Mizuno", local: "美津の", cat: "eat", lat: 34.6684, lng: 135.5026, area: "Namba", blurb: "Okonomiyaki counter, expect a queue", guides: 7, videos: 14, voyage: true },
  { name: "Rikuro Ojisan", cat: "eat", lat: 34.666, lng: 135.501, area: "Namba", blurb: "Wobbly cheesecake, sold warm", guides: 3, videos: 19 },
  { name: "Shinsaibashi-suji", cat: "buy", lat: 34.672, lng: 135.5013, area: "Shinsaibashi", blurb: "Long covered shopping street", guides: 9, videos: 23, views: 4100, voyage: true, alias: "Shinsaibashi" },
  { name: "Den Den Town", cat: "buy", lat: 34.6595, lng: 135.506, area: "Nippombashi", blurb: "Games, figures and electronics", guides: 6, videos: 13, views: 2500, voyage: true },
  { name: "Sennichimae Doguyasuji", cat: "buy", lat: 34.6644, lng: 135.503, area: "Namba", blurb: "Cookware street, good for knives", guides: 5, videos: 9, alias: "Doguyasuji" },
];
export const JAPAN: Spot[] = [
  ["Shibuya Crossing", "Tokyo", 35.6595, 139.7005, 9, 30, 60000], ["Fushimi Inari Taisha", "Kyoto", 34.9671, 135.7727, 10, 33, 70000], ["Senso-ji", "Tokyo", 35.7148, 139.7967, 9, 25, 40000],
  ["Dotonbori", "Osaka", 34.6687, 135.5013, 8, 26, 21000], ["Kiyomizu-dera", "Kyoto", 34.9949, 135.785, 8, 20, 32000], ["teamLab Planets", "Tokyo", 35.6491, 139.7898, 3, 34, 0],
  ["Nara Park", "Nara", 34.685, 135.843, 8, 18, 15000], ["Arashiyama", "Kyoto", 35.0094, 135.6668, 7, 17, 14000], ["Itsukushima Shrine", "Hiroshima", 34.296, 132.3198, 6, 9, 26000], ["Osaka Castle", "Osaka", 34.6873, 135.5262, 6, 12, 52000], ["Tokyo Skytree", "Tokyo", 35.7101, 139.8107, 5, 8, 45000],
].map(([name, city, lat, lng, guides, videos, views]) => ({ name: String(name), city: String(city), lat: Number(lat), lng: Number(lng), guides: Number(guides), videos: Number(videos), views: Number(views) || undefined, cat: "see" as const, area: "", blurb: "A well-known place" }));
const CITIES: Record<string, [number, number, string, string]> = { osaka: [34.6937, 135.5023, "Osaka", "city"], tokyo: [35.6769, 139.7639, "Tokyo", "city"], kyoto: [35.0116, 135.7681, "Kyoto", "city"], nara: [34.6851, 135.8048, "Nara", "city"], hiroshima: [34.3853, 132.4553, "Hiroshima", "city"], japan: [36.5, 139.2, "Japan", "country"] };

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const setFor = (q: string): Spot[] => (/japan (travel|top)|visit in japan/i.test(q) ? JAPAN : SPOTS.filter((s) => s.cat === (/eat|food|restaurant/i.test(q) ? "eat" : /shop/i.test(q) ? "buy" : "see")));

export const down = new Set<string>(); // switch services off: "tavily", "youtube", "wikivoyage", "wikipedia", "ai", "nominatim"
export const calls: string[] = [];
export const seen = { prompts: [] as string[] };

export async function world(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  const p = u.pathname, q = u.searchParams;
  const is = (name: string) => { calls.push(name); if (down.has(name)) throw new TypeError("fetch failed"); };

  if (p.endsWith("/search") && u.host.includes("nominatim") || p === "/nominatim/search" ) {
    is("nominatim");
    const text = (q.get("q") ?? "").toLowerCase(), first = text.split(",")[0].trim();
    const c = CITIES[first];
    if (c) return json([{ lat: String(c[0]), lon: String(c[1]), name: c[2], display_name: `${c[2]}, Japan`, addresstype: c[3], importance: c[3] === "country" ? 0.9 : 0.7, address: { country: "Japan", country_code: "jp" } }]);
    const s = [...SPOTS, ...JAPAN].find((x) => x.name.toLowerCase() === first);
    return json(s ? [{ lat: String(s.lat), lon: String(s.lng), name: s.name, display_name: `${s.name}, ${s.area || "Japan"}`, importance: 0.4 }] : []);
  }
  if (u.host.includes("photon") || p === "/photon/api/") return json({ features: [] });
  if (u.host.includes("wikivoyage") || p === "/wikivoyage") {
    is("wikivoyage");
    if (q.get("list") === "search") return json({ query: { search: [{ title: "Osaka" }] } });
    if (q.get("list") === "allpages") return json({ query: { allpages: [] } });
    return json({ query: { pages: [{ title: "Osaka", revisions: [{ slots: { main: { content: SPOTS.filter((s) => s.voyage).map((s) => `* {{${s.cat} | name=${s.name} | alt=${s.local ?? ""} | lat=${s.lat} | long=${s.lng} | wikipedia=${s.views ? s.name : ""} | content=${s.blurb}. More about it.}}`).join("\n") } } }] }] } });
  }
  if (u.host.includes("commons")) {
    is("commons");
    const name = (q.get("gsrsearch") ?? "").match(/"([^"]+)"/)?.[1] ?? "";
    return json(name === "Takoyaki Wanaka" ? { query: { pages: [{ title: "File:Takoyaki Wanaka, Osaka.jpg", index: 1, imageinfo: [{ thumburl: `${process.env.FAKE_PHOTOS ?? "https://upload.wikimedia.org"}/photo/wanaka.jpg`, descriptionurl: "https://commons.wikimedia.org/wiki/File:Takoyaki_Wanaka,_Osaka.jpg", mime: "image/jpeg" }] }] } } : { batchcomplete: true });
  }
  if (u.host.includes("wikipedia") || p === "/wikipedia") {
    is("wikipedia");
    // like the real one: reads for half of the pages now, the rest in a second part
    const asked = (q.get("titles") ?? "").split("|"), part2 = !!q.get("pvipcontinue");
    const pages = asked.map((t, i) => {
      const s = [...SPOTS, ...JAPAN].find((x) => x.views && x.name === t);
      if (!s) return { title: t, missing: true };
      const mine = part2 ? i % 2 === 1 : i % 2 === 0;
      return { title: t, fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(t)}`, ...(part2 ? {} : { coordinates: [{ lat: s.lat, lon: s.lng }], thumbnail: { source: `${process.env.FAKE_PHOTOS ?? "https://upload.wikimedia.org"}/photo/${encodeURIComponent(t)}.jpg` } }), ...(mine ? { pageviews: { "2026-12-01": Math.round(s.views! / 2), "2026-12-02": Math.round(s.views! / 2), "2026-12-03": null } } : {}) };
    });
    return json({ ...(part2 ? {} : { continue: { pvipcontinue: "x", continue: "||" } }), query: { pages } });
  }
  if (p.endsWith("/usage")) return json({ account: { plan_usage: 12, plan_limit: 1000 } });
  if (u.host.includes("tavily") || p === "/tavily/search") {
    is("tavily");
    const spots = setFor(body.query);
    return json({ results: Array.from({ length: 10 }, (_, i) => ({
      title: `Travel guide ${i + 1}: ${body.query.includes("Japan") && !body.query.includes("Osaka") ? "Japan" : "Osaka"}`, url: `https://guide${i + 1}.example/osaka`, content: "short",
      raw_content: `# A guide\n${spots.filter((s) => i < s.guides).map((s, n) => `## ${n + 1}. ${i % 3 === 2 && s.alias ? s.alias : s.name}\nSome words about ${s.blurb.toLowerCase()} and how to get there by train.`).join("\n")}\n${"Filler text for a long page. ".repeat(30)}`,
    })) });
  }
  if (p.endsWith("/youtube/v3/search")) {
    is("youtube");
    return json({ items: Array.from({ length: 40 }, (_, i) => ({ id: { videoId: `vid${/japan travel/i.test(q.get("q") ?? "") ? "J" : /food/i.test(q.get("q") ?? "") ? "F" : /shop/i.test(q.get("q") ?? "") ? "S" : "A"}${String(i).padStart(3, "0")}` } })) });
  }
  if (p.endsWith("/youtube/v3/videos")) {
    is("youtube");
    return json({ items: (q.get("id") ?? "").split(",").map((id) => {
      const i = Number(id.slice(-3)) || 0, k = id[3];
      const spots = k === "J" ? JAPAN : SPOTS.filter((s) => s.cat === (k === "F" ? "eat" : k === "S" ? "buy" : "see"));
      return { id, snippet: { title: k === "J" ? `Japan in ${i + 5} days` : `Osaka in ${(i % 4) + 1} days: what to do (${i + 1})`, channelTitle: `Channel ${i + 1}`, tags: ["osaka"], description: `Chapters\n0:00 Intro\n${spots.filter((s) => i < s.videos).map((s, n) => `${n + 1}:${String((n * 7 + 12) % 60).padStart(2, "0")} ${s.name}`).join("\n")}\nThanks for watching` }, statistics: { viewCount: String(2_000_000 / (i + 1) | 0) } };
    }) });
  }
  if (p.endsWith("/oembed")) { is("oembed"); return json({ title: "3 spots you can't miss in Osaka 🇯🇵 Kuromon Ichiba Market, Shinsekai and my favourite takoyaki stall #osaka", author_name: "traveller" }); }
  if (/^\/(ZS|t\/)/.test(p)) return new Response(null, { status: 302, headers: { location: "https://www.tiktok.com/@traveller/video/7123456789012345678?is_from_webapp=1" } });
  if (p.includes(":generateContent")) {
    is("ai");
    const text: string = body.contents[0].parts.map((x: { text?: string }) => x.text ?? "").join("");
    seen.prompts.push(text);
    const answer = /Someone saved a travel video/.test(text)
      ? [{ name: "Kuromon Ichiba Market", city: "Osaka", country: "Japan", category: "food", area: "Nippombashi", blurb: "Covered market for grilled seafood" }, { name: "Shinsekai", city: "", country: "", category: "sights", area: "Tennoji", blurb: "Old-school streets under a tower" }, { unnamed: "a takoyaki stall" }, { name: "Nowhere Bar", city: "Osaka", country: "Japan", category: "food" }]
      : /first-time visitor|most visitors/.test(text)
        ? [...JAPAN.map((s) => ({ name: s.name, local: "", aliases: [], city: s.city, blurb: s.blurb, wiki: s.views ? s.name : "" })), { name: "Invented Palace", city: "Tokyo", blurb: "Made up", wiki: "" }]
        : [...setFor(/eat and drink/.test(text) ? "food" : /places to shop/.test(text) ? "shop" : "sights").map((s) => ({ name: s.name, local: s.local ?? "", aliases: s.alias ? [s.alias] : [], area: s.area, blurb: s.blurb, wiki: s.views ? s.name : "" })), { name: "Invented Tower", local: "", aliases: ["Tower"], area: "", blurb: "Made up by the AI", wiki: "" }];
    return json({ candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(answer) + "\n```" }] } }] });
  }
  if (p.endsWith("/v1beta/models")) return json({ models: [] });
  return json({ error: `not in the pretend world: ${u}` }, 404);
}
