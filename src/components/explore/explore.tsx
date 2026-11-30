"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BarChart3, Columns2, Flame, List, Map as MapIcon, SlidersHorizontal, TrendingUp, X, Settings2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Chip, Dialog, Empty, Field, Notice, Segmented, Select, Skeleton } from "@/components/ui";
import { useLocation } from "@/components/providers";
import { LocationButton } from "@/components/location-picker";
import { MapView, type MapMarker } from "@/components/map";
import { PlaceCard, fromDiscover, fromSaved } from "@/components/place/place-card";
import { api, cn, fmtDate } from "@/lib/client/api";
import { DISCOVERY_CATEGORIES } from "@/lib/categories";

const GROUPS = [
  { id: "FOOD", label: "Food", emoji: "🍜" }, { id: "ATTRACTIONS", label: "Attractions", emoji: "🏛️" }, { id: "NATURE", label: "Nature", emoji: "🏞️" }, { id: "ACTIVITIES", label: "Activities", emoji: "🎡" },
] as const;

const SECTIONS = [
  { id: "nearbyFood", label: "Popular restaurants nearby" }, { id: "attractions", label: "Attractions" }, { id: "hiddenGems", label: "Hidden gems" },
  { id: "activities", label: "Recommended activities" }, { id: "openNow", label: "Open now" }, { id: "cheapEats", label: "Cheap eats" },
  { id: "saved", label: "Saved places nearby" }, { id: "trending", label: "Trending destinations" }, { id: "trips", label: "Upcoming trips" }, { id: "overview", label: "Personal travel overview" }, { id: "mapPreview", label: "Map preview" },
];

type Filters = { minRating: string; minReviews: string; maxPrice: string; openNow: boolean; favourites: boolean; visited: "" | "yes" | "no"; tag: string; sort: string };
const NO_FILTERS: Filters = { minRating: "", minReviews: "", maxPrice: "", openNow: false, favourites: false, visited: "", tag: "", sort: "score" };

function useDiscover(params: Record<string, string | undefined>, enabled = true) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "") as [string, string][]).toString();
  return useQuery({ queryKey: ["discover", qs], enabled, queryFn: () => api<{ items: any[]; saved: any[]; error?: { code: string; message: string } }>(`/api/discover?${qs}`), staleTime: 120_000 });
}

export function ExplorePage({ userName }: { userName: string }) {
  const { loc, radiusKm } = useLocation();
  const [group, setGroup] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [text, setText] = useState(""); const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS); const [fOpen, setFOpen] = useState(false);
  const [view, setView] = useState<"list" | "map" | "split">("split"); const [expanded, setExpanded] = useState(false);
  const [sections, setSections] = useState<string[]>(SECTIONS.map((s) => s.id)); const [cfg, setCfg] = useState(false);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem("routiq.sections") || "null"); if (Array.isArray(s)) setSections(s); } catch { /* ignore */ } }, []);
  const saveSections = (s: string[]) => { setSections(s); try { localStorage.setItem("routiq.sections", JSON.stringify(s)); } catch { /* ignore */ } api("/api/settings", { method: "PATCH", body: { dashboard: { sections: s } } }).catch(() => {}); };

  const [greet, setGreet] = useState("Hello");
  useEffect(() => { const h = new Date().getHours(); setGreet(h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"); }, []);
  const browsing = !!(cat || group || query);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{greet}, {userName.split(" ")[0]}</p>
          <h1 className="mt-1 text-4xl leading-tight md:text-5xl">What&apos;s worth your time in <span className="text-accent">{loc.label}</span>?</h1>
        </div>
        <div className="flex flex-wrap gap-2"><LocationButton /><Link href={`/destination?name=${encodeURIComponent(loc.label)}&lat=${loc.lat}&lng=${loc.lng}`} className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface2">Destination guide</Link>{!browsing && <Button variant="ghost" size="icon" onClick={() => setCfg(true)} aria-label="Customise dashboard"><Settings2 className="size-[18px]" /></Button>}</div>
      </div>
      {loc.source === "default" && <Notice tone="info" className="mt-4">Showing the default location. Use <b>your current location</b> or search any city above for personalised results.</Notice>}

      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(text.trim()); setCat(null); setGroup(null); }} role="search">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Search ${loc.label} — “best ramen”, “temple”…`} aria-label="Search places near the selected location"
          className="h-12 flex-1 rounded-2xl border border-line bg-surface px-4 text-[15px] shadow-sm placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" />
        <Button type="submit" variant="navy" className="h-12 px-6">Search</Button>
        {query && <Button type="button" className="h-12" onClick={() => { setQuery(""); setText(""); }}><X className="size-4" />Clear</Button>}
      </form>

      <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Categories">
        <Chip active={!group && !cat && !query} onClick={() => { setGroup(null); setCat(null); setQuery(""); setText(""); }}>For you</Chip>
        {GROUPS.map((g) => <Chip key={g.id} active={group === g.id} onClick={() => { setGroup(g.id); setCat(null); setQuery(""); }}><span aria-hidden>{g.emoji}</span>{g.label}</Chip>)}
      </div>
      {group && (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1" aria-label={`${group} subcategories`}>
          <Chip active={!cat} onClick={() => setCat(null)} className="border-dashed">All {group.toLowerCase()}</Chip>
          {DISCOVERY_CATEGORIES.filter((c) => c.group === group).map((c) => <Chip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>{c.label}</Chip>)}
        </div>
      )}

      {browsing ? (
        <Results group={group} cat={cat} query={query} filters={filters} setFilters={setFilters} fOpen={fOpen} setFOpen={setFOpen} view={view} setView={setView} expanded={expanded} setExpanded={setExpanded} />
      ) : (
        <Dashboard sections={sections} setGroup={setGroup} setCat={setCat} />
      )}

      <Dialog open={cfg} onClose={() => setCfg(false)} title="Customise dashboard">
        <p className="mb-3 text-sm text-muted">Choose which sections appear on your Explore page.</p>
        <div className="space-y-1">
          {SECTIONS.map((s) => (
            <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-surface2">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={sections.includes(s.id)} onChange={(e) => saveSections(e.target.checked ? [...sections, s.id] : sections.filter((x) => x !== s.id))} />{s.label}
            </label>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

function Results({ group, cat, query, filters, setFilters, fOpen, setFOpen, view, setView, expanded, setExpanded }: any) {
  const { loc, radiusKm } = useLocation();
  const cats = cat ? cat : group ? DISCOVERY_CATEGORIES.filter((c) => c.group === group && !c.text).slice(0, 4).map((c) => c.id).join(",") + "," + DISCOVERY_CATEGORIES.filter((c) => c.group === group && c.text).slice(0, 1).map((c) => c.id).join(",") : "";
  const params = { lat: String(loc.lat), lng: String(loc.lng), radiusKm: String(radiusKm), categories: cats.replace(/,$/, ""), q: query || undefined, minRating: filters.minRating, minReviews: filters.minReviews, maxPrice: filters.maxPrice, openNow: filters.openNow ? "1" : undefined, favourites: filters.favourites ? "1" : undefined, visited: filters.visited || undefined, tag: filters.tag || undefined, sort: filters.sort, saved: "1", limit: "40" };
  const q = useDiscover(params);
  const [sel, setSel] = useState<string | null>(null); const [hover, setHover] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const markers: MapMarker[] = useMemo(() => [
    ...items.map((i: any, n: number) => ({ id: i.googlePlaceId, lat: i.lat, lng: i.lng, label: String(n + 1), title: i.name, color: i.saved?.statuses.includes("VISITED") ? "#2f7d4f" : "#d4502a" })),
    ...(q.data?.saved ?? []).filter((s: any) => !items.some((i: any) => i.saved?.id === s.id)).map((s: any) => ({ id: s.id, lat: s.lat, lng: s.lng, title: s.name + " (saved)", color: "#0369a1" })),
  ], [items, q.data?.saved]);
  const listRef = useRef<HTMLDivElement>(null);
  const select = (id: string) => { setSel(id); document.getElementById(`card-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); };
  const activeFilters = Object.entries(filters).filter(([k, v]) => v && v !== NO_FILTERS[k as keyof Filters]).length;
  const title = query ? `Results for “${query}”` : cat ? DISCOVERY_CATEGORIES.find((c) => c.id === cat)?.label : `${group?.[0]}${group?.slice(1).toLowerCase()}`;

  return (
    <section className="mt-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-2xl">{title}</h2>
        {q.data && <span className="text-sm text-muted">{items.length} places within {radiusKm} km</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setFOpen(!fOpen)} aria-expanded={fOpen}><SlidersHorizontal className="size-3.5" />Filters{activeFilters > 0 && <Badge tone="accent">{activeFilters}</Badge>}</Button>
          <Segmented value={expanded ? "expanded" : "compact"} onChange={(v) => setExpanded(v === "expanded")} label="Card density" options={[{ value: "expanded", label: "Cards" }, { value: "compact", label: "Compact" }]} />
          <Segmented value={view} onChange={setView} label="View" options={[{ value: "list", label: <><List className="size-3.5" />List</> }, { value: "split", label: <><Columns2 className="size-3.5" />Split</> }, { value: "map", label: <><MapIcon className="size-3.5" />Map</> }]} />
        </div>
      </div>
      {fOpen && <FilterPanel filters={filters} setFilters={setFilters} />}
      {q.data?.error && <Notice className="mb-4"><b>Google results unavailable.</b> {q.data.error.message}</Notice>}
      <div className={cn("grid gap-4", view === "split" && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        {view !== "map" && (
          <div ref={listRef} className={cn("space-y-3", view === "split" && "lg:max-h-[calc(100dvh-14rem)] lg:overflow-y-auto lg:pr-2")}>
            {q.isLoading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44" />)}
            {items.map((i: any) => <div key={i.googlePlaceId} id={`card-${i.googlePlaceId}`}><PlaceCard place={fromDiscover(i)} compact={!expanded} selected={sel === i.googlePlaceId || hover === i.googlePlaceId} onSelect={() => setSel(i.googlePlaceId)} onHover={(on) => setHover(on ? i.googlePlaceId : null)} /></div>)}
            {!q.isLoading && !items.length && !q.data?.error && <Empty icon={<Sparkles className="size-5" />} title="Nothing matched">Try a larger radius, fewer filters, or another category.</Empty>}
            {(q.data?.saved?.length ?? 0) > 0 && (
              <div className="pt-3"><h3 className="mb-2 text-lg">Your saved places nearby</h3><div className="space-y-3">{q.data!.saved.slice(0, 8).map((s: any) => <PlaceCard key={s.id} compact place={fromSaved(s)} selected={sel === s.id} onSelect={() => setSel(s.id)} />)}</div></div>
            )}
          </div>
        )}
        {view !== "list" && <MapView className={cn("overflow-hidden rounded-2xl border border-line", view === "split" ? "h-[50dvh] lg:sticky lg:top-20 lg:h-[calc(100dvh-14rem)]" : "h-[70dvh]")} markers={[{ id: "_origin", lat: loc.lat, lng: loc.lng, origin: true, title: "You are here" }, ...markers]} selectedId={sel} onSelect={select} radiusM={radiusKm * 1000} center={loc} fit={false} zoom={radiusKm <= 3 ? 14 : radiusKm <= 10 ? 12 : radiusKm <= 25 ? 10 : 9} />}
      </div>
    </section>
  );
}

function FilterPanel({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void }) {
  const tags = useQuery({ queryKey: ["tags"], queryFn: () => api<{ tags: { name: string }[] }>("/api/tags"), staleTime: 60_000 });
  const set = (p: Partial<Filters>) => setFilters({ ...filters, ...p });
  return (
    <div className="mb-4 grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Min Google rating"><Select value={filters.minRating} onChange={(e) => set({ minRating: e.target.value })}><option value="">Any</option><option value="3.5">3.5+</option><option value="4">4.0+</option><option value="4.5">4.5+</option></Select></Field>
      <Field label="Min reviews"><Select value={filters.minReviews} onChange={(e) => set({ minReviews: e.target.value })}><option value="">Any</option><option value="50">50+</option><option value="200">200+</option><option value="1000">1,000+</option><option value="5000">5,000+</option></Select></Field>
      <Field label="Max price"><Select value={filters.maxPrice} onChange={(e) => set({ maxPrice: e.target.value })}><option value="">Any</option><option value="1">$</option><option value="2">$$</option><option value="3">$$$</option></Select></Field>
      <Field label="Sort by"><Select value={filters.sort} onChange={(e) => set({ sort: e.target.value })}><option value="score">Routiq score</option><option value="distance">Distance</option><option value="rating">Rating</option><option value="reviews">Review count</option></Select></Field>
      <Field label="My status"><Select value={filters.visited} onChange={(e) => set({ visited: e.target.value as Filters["visited"] })}><option value="">All</option><option value="no">Not visited yet</option><option value="yes">Visited</option></Select></Field>
      <Field label="My tag"><Select value={filters.tag} onChange={(e) => set({ tag: e.target.value })}><option value="">Any</option>{tags.data?.tags.map((t) => <option key={t.name}>{t.name}</option>)}</Select></Field>
      <div className="flex items-end gap-3 sm:col-span-2"><Chip active={filters.openNow} onClick={() => set({ openNow: !filters.openNow })}>Open now</Chip><Chip active={filters.favourites} onClick={() => set({ favourites: !filters.favourites })}>Favourites only</Chip><Button size="sm" variant="ghost" onClick={() => setFilters(NO_FILTERS)}>Reset</Button></div>
    </div>
  );
}

function Rail({ title, subtitle, icon, query, empty, more }: { title: string; subtitle?: string; icon?: React.ReactNode; query: ReturnType<typeof useDiscover>; empty?: string; more?: () => void }) {
  const items = query.data?.items ?? [];
  return (
    <section className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-2xl">{icon}{title}</h2>{subtitle && <p className="text-sm text-muted">{subtitle}</p>}</div>
        {more && items.length > 0 && <Button variant="ghost" size="sm" onClick={more}>See all<ArrowRight className="size-3.5" /></Button>}
      </div>
      {query.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-72" />)}</div>
        : query.data?.error && !items.length ? <Notice>{query.data.error.message}</Notice>
        : items.length ? <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-4">{items.slice(0, 4).map((i: any) => <div key={i.googlePlaceId} className="w-[78vw] shrink-0 snap-start md:w-auto"><PlaceCard place={fromDiscover(i)} /></div>)}</div>
        : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{empty ?? "Nothing found in this radius."}</p>}
    </section>
  );
}

function Dashboard({ sections, setGroup, setCat }: { sections: string[]; setGroup: (g: string | null) => void; setCat: (c: string | null) => void }) {
  const { loc, radiusKm } = useLocation();
  const base = { lat: String(loc.lat), lng: String(loc.lng), radiusKm: String(radiusKm), limit: "8" };
  const on = (id: string) => sections.includes(id);
  const food = useDiscover({ ...base, categories: "restaurants,local_food" }, on("nearbyFood"));
  const attr = useDiscover({ ...base, categories: "landmarks,historical,museums" }, on("attractions"));
  const gems = useDiscover({ ...base, categories: "restaurants,landmarks,parks,cafes", preset: "hidden_gems" }, on("hiddenGems"));
  const acts = useDiscover({ ...base, categories: "theme_parks,markets,entertainment,unique" }, on("activities"));
  const openNow = useDiscover({ ...base, categories: "restaurants,cafes,landmarks", openNow: "1" }, on("openNow"));
  const cheap = useDiscover({ ...base, categories: "restaurants,street_food", preset: "cheap_eats" }, on("cheapEats"));
  const saved = useDiscover({ ...base, categories: "", saved: "1" }, on("saved"));
  const trips = useQuery({ queryKey: ["trips"], enabled: on("trips"), queryFn: () => api<any[]>("/api/trips") });
  const stats = useQuery({ queryKey: ["stats", 0], enabled: on("overview"), queryFn: () => api<any>("/api/stats") });
  const mapSaved = useQuery({ queryKey: ["map", 0], enabled: on("mapPreview"), queryFn: () => api<any>("/api/map") });
  const go = (g: string, c?: string) => { setGroup(g); setCat(c ?? null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const upcoming = (trips.data ?? []).filter((t) => ["UPCOMING", "ONGOING", "PLANNING"].includes(t.status)).slice(0, 3);
  return (
    <div className="page-enter">
      {(on("overview") || on("trips")) && (
        <div className="mt-8 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          {on("overview") && (
            <div className="rounded-3xl bg-navy p-6 text-white">
              <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-xl"><BarChart3 className="size-5 text-accent" />Your travel so far</h2><Link href="/stats" className="text-xs text-white/60 hover:text-white">Full statistics →</Link></div>
              {stats.isLoading ? <Skeleton className="mt-4 h-20 bg-white/10" /> : (
                <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {[["Countries", stats.data?.countriesVisited], ["Cities", stats.data?.citiesVisited], ["Places visited", stats.data?.placesVisited], ["Saved places", stats.data?.savedPlaces]].map(([k, v]) => (
                    <div key={k as string}><dd className="font-display text-4xl">{v ?? 0}</dd><dt className="text-xs text-white/60">{k}</dt></div>
                  ))}
                </dl>
              )}
            </div>
          )}
          {on("trips") && (
            <div className="rounded-3xl border border-line bg-surface p-6">
              <div className="flex items-center justify-between"><h2 className="text-xl">Upcoming trips</h2><Link href="/trips" className="text-xs text-muted hover:text-ink">All trips →</Link></div>
              {trips.isLoading ? <Skeleton className="mt-4 h-16" /> : upcoming.length ? <ul className="mt-3 space-y-2">{upcoming.map((t) => <li key={t.id}><Link href={`/trips/${t.id}`} className="flex items-center justify-between rounded-xl px-3 py-2.5 hover:bg-surface2"><span><span className="block font-medium">{t.name}</span><span className="text-xs text-muted">{fmtDate(t.startDate, { day: "numeric", month: "short" })} – {fmtDate(t.endDate)} · {t.stops} stops</span></span><Badge tone={t.status === "ONGOING" ? "good" : "accent"}>{t.status.toLowerCase()}</Badge></Link></li>)}</ul>
                : <p className="mt-3 text-sm text-muted">No upcoming trips. <Link href="/trips" className="text-accent underline">Plan one</Link> — or ask the AI assistant to draft an itinerary.</p>}
            </div>
          )}
        </div>
      )}
      {on("mapPreview") && (
        <section className="mt-10"><div className="mb-3 flex items-end justify-between"><h2 className="text-2xl">Around you</h2><Link href="/map" className="text-sm text-muted hover:text-ink">Open My Map →</Link></div>
          <MapView className="h-64 overflow-hidden rounded-3xl border border-line md:h-80" markers={[{ id: "_o", lat: loc.lat, lng: loc.lng, origin: true, title: "You are here" }, ...(mapSaved.data?.places ?? []).filter((p: any) => Math.abs(p.lat - loc.lat) < 1 && Math.abs(p.lng - loc.lng) < 1).map((p: any) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: p.category?.color }))]} center={loc} zoom={12} fit={false} radiusM={radiusKm * 1000} /></section>
      )}
      {on("nearbyFood") && <Rail title="Where to eat" subtitle="Highly rated, popular and close — ranked by Routiq score" icon="🍜" query={food} more={() => go("FOOD")} />}
      {on("attractions") && <Rail title="Worth seeing" subtitle="Landmarks, history and museums" icon="🏛️" query={attr} more={() => go("ATTRACTIONS")} />}
      {on("hiddenGems") && <Rail title="Hidden gems" subtitle="Rated 4.5+ with a modest review count (derived from Google metrics)" icon={<Flame className="size-5 text-accent" />} query={gems} empty="No hidden gems matched here — try a bigger radius." />}
      {on("activities") && <Rail title="Things to do" subtitle="Activities, markets and local experiences" icon="🎡" query={acts} more={() => go("ACTIVITIES")} />}
      {on("openNow") && <Rail title="Open right now" subtitle="Based on Google's current opening status" query={openNow} />}
      {on("cheapEats") && <Rail title="Cheap eats" subtitle="Price level $ or free" query={cheap} empty="No budget places with price data nearby." />}
      {on("saved") && (
        <section className="mt-10"><h2 className="mb-3 text-2xl">Your saved places nearby</h2>
          {saved.isLoading ? <Skeleton className="h-40" /> : saved.data?.saved.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{saved.data.saved.slice(0, 6).map((s: any) => <PlaceCard key={s.id} compact place={fromSaved(s)} />)}</div>
            : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nothing saved within {radiusKm} km yet. Use <b>Add place</b> or the bookmark on any card.</p>}
        </section>
      )}
      {on("trending") && (
        <section className="mt-10"><h2 className="flex items-center gap-2 text-2xl"><TrendingUp className="size-5 text-accent" />Trending destinations</h2>
          <Notice tone="info" className="mt-3">Routiq doesn&apos;t show trending destinations because no reliable, permitted trend data source is configured — and it won&apos;t make numbers up. You can record social buzz yourself with the <b>Instagram Worthy</b> / <b>TikTok Popular</b> tags and link references on any place.</Notice>
        </section>
      )}
    </div>
  );
}
