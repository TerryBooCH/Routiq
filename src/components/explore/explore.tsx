"use client";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Columns2, List, Map as MapIcon, SlidersHorizontal, TrendingUp, X, Settings2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Chip, Dialog, Empty, Field, Notice, Segmented, Select, Skeleton } from "@/components/ui";
import { useLocation } from "@/components/providers";
import { LocationButton } from "@/components/location-picker";
import { MapView, type MapMarker } from "@/components/map";
import { PlaceCard, fromDiscover, fromSaved } from "@/components/place/place-card";
import { api, cn, fmtDate } from "@/lib/client/api";
import { DISCOVERY_CATEGORIES, GROUP_DEFAULTS } from "@/lib/categories";

const GROUPS = [
  { id: "FOOD", label: "Food", emoji: "🍜" }, { id: "ATTRACTIONS", label: "Attractions", emoji: "🏛️" }, { id: "NATURE", label: "Nature", emoji: "🏞️" }, { id: "ACTIVITIES", label: "Activities", emoji: "🎡" },
] as const;

const SECTIONS = [
  { id: "suggestions", label: "Nearby suggestions (food, sights, hidden gems…)" }, { id: "saved", label: "Saved places nearby" },
  { id: "trips", label: "Upcoming trips" }, { id: "overview", label: "Travel overview" }, { id: "mapPreview", label: "Map preview" }, { id: "trending", label: "Trending destinations note" },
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
  const [sections, setSections] = useState<string[]>(SECTIONS.filter((s) => s.id !== "trending").map((s) => s.id)); const [cfg, setCfg] = useState(false);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem("routiq.sections2") || "null"); if (Array.isArray(s)) setSections(s); } catch { /* ignore */ } }, []);
  const saveSections = (s: string[]) => { setSections(s); try { localStorage.setItem("routiq.sections2", JSON.stringify(s)); } catch { /* ignore */ } api("/api/settings", { method: "PATCH", body: { dashboard: { sections: s } } }).catch(() => {}); };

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
  // Browsing a whole group costs at most 2 Google lookups (one per category); pick a sub-category for a single lookup.
  const cats = cat ? cat : group ? (GROUP_DEFAULTS[group] ?? []).slice(0, 2).join(",") : "";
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

function UsageHint({ lookups = 1 }: { lookups?: number }) {
  const u = useQuery({ queryKey: ["g-usage"], queryFn: () => api<any>("/api/google/usage"), staleTime: 15_000 });
  const b = u.data?.buckets.find((x: any) => x.id === "places_search");
  if (!b) return null;
  return <span className="text-xs text-muted">{lookups} Google lookup{lookups > 1 ? "s" : ""} · {b.usedMonth}/{b.monthly} used this month</span>;
}

const TABS = [
  { id: "eat", label: "Eat", emoji: "🍜", categories: "restaurants", preset: undefined, sub: "Popular and well rated nearby" },
  { id: "see", label: "See", emoji: "🏛️", categories: "landmarks", preset: undefined, sub: "Landmarks and sights" },
  { id: "do", label: "Do", emoji: "🎡", categories: "markets", preset: undefined, sub: "Markets and local experiences" },
  { id: "gems", label: "Hidden gems", emoji: "💎", categories: "restaurants", preset: "hidden_gems", sub: "Rated 4.5+ with a modest review count" },
  { id: "cheap", label: "Cheap eats", emoji: "🥡", categories: "restaurants", preset: "cheap_eats", sub: "Price level $ or free" },
  { id: "open", label: "Open now", emoji: "🟢", categories: "restaurants", preset: undefined, sub: "Open at this moment", open: true },
] as const;

function Suggestions() {
  const { loc, radiusKm } = useLocation();
  const [armed, setArmed] = useState(false); const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("eat");
  const t = TABS.find((x) => x.id === tab)!;
  const q = useDiscover({ lat: String(loc.lat), lng: String(loc.lng), radiusKm: String(radiusKm), categories: t.categories, preset: t.preset, openNow: "open" in t ? "1" : undefined, limit: "8" }, armed);
  const items = q.data?.items ?? [];
  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-2xl">Nearby suggestions</h2><p className="text-sm text-muted">{armed ? t.sub : "Loads on request so you stay in control of Google usage."}</p></div>{armed && <UsageHint />}</div>
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">{TABS.map((x) => <Chip key={x.id} active={tab === x.id} onClick={() => { setTab(x.id); setArmed(true); }}><span aria-hidden>{x.emoji}</span>{x.label}</Chip>)}</div>
      {!armed ? (
        <div className="rounded-3xl border border-dashed border-line bg-surface px-6 py-10 text-center"><p className="font-medium">See what&apos;s good around {loc.label}</p><p className="mx-auto mt-1 max-w-sm text-sm text-muted">Pick a tab above or press the button. Each tab uses one Google lookup, and results are remembered for 15 minutes.</p>
          <Button className="mt-4" variant="primary" onClick={() => setArmed(true)}><Sparkles className="size-4" />Show suggestions</Button><div className="mt-2"><UsageHint /></div></div>
      ) : q.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-72" />)}</div>
        : q.data?.error && !items.length ? <Notice>{q.data.error.message}</Notice>
        : items.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{items.slice(0, 8).map((i: any) => <PlaceCard key={i.googlePlaceId} place={fromDiscover(i)} />)}</div>
        : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nothing found in this radius — try a bigger radius.</p>}
    </section>
  );
}

function Onboarding() {
  const { loc } = useLocation();
  const places = useQuery({ queryKey: ["places", "count"], queryFn: () => api<{ total: number }>("/api/places?pageSize=1") });
  const trips = useQuery({ queryKey: ["trips"], queryFn: () => api<any[]>("/api/trips") });
  if (places.isLoading || trips.isLoading || ((places.data?.total ?? 0) > 0 && (trips.data?.length ?? 0) > 0)) return null;
  const steps = [
    { done: loc.source !== "default", title: "Choose where you are", text: "Use your location or search a city.", href: undefined as string | undefined },
    { done: (places.data?.total ?? 0) > 0, title: "Save a few places", text: "Tap the bookmark on any card, or add one by link.", href: "/places" },
    { done: (trips.data?.length ?? 0) > 0, title: "Plan a trip", text: "Drop places into days and let Routiq check the schedule.", href: "/trips" },
  ];
  return (
    <div className="mt-6 grid gap-3 rounded-3xl border border-line bg-surface p-4 sm:grid-cols-3" aria-label="Getting started">
      {steps.map((s, n) => (
        <div key={s.title} className="flex gap-3 rounded-2xl p-2"><span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-good text-white" : "bg-surface2 text-muted"}`}>{s.done ? "✓" : n + 1}</span>
          <div><div className="text-sm font-medium">{s.href ? <Link href={s.href} className="hover:text-accent">{s.title}</Link> : s.title}</div><div className="text-xs text-muted">{s.text}</div></div></div>
      ))}
    </div>
  );
}

function Dashboard({ sections, setGroup, setCat }: { sections: string[]; setGroup: (g: string | null) => void; setCat: (c: string | null) => void }) {
  const { loc, radiusKm } = useLocation();
  const on = (id: string) => sections.includes(id);
  const saved = useDiscover({ lat: String(loc.lat), lng: String(loc.lng), radiusKm: String(radiusKm), categories: "", saved: "1" }, false);
  const savedNear = useQuery({ queryKey: ["saved-near", loc.lat, loc.lng, radiusKm], enabled: on("saved"), queryFn: () => api<any[]>(`/api/places?lat=${loc.lat}&lng=${loc.lng}&radiusKm=${radiusKm}&sort=distance&pageSize=6`).then((r: any) => r.items) });
  void saved; void setGroup; void setCat;
  const trips = useQuery({ queryKey: ["trips"], enabled: on("trips"), queryFn: () => api<any[]>("/api/trips") });
  const stats = useQuery({ queryKey: ["stats", 0], enabled: on("overview"), queryFn: () => api<any>("/api/stats") });
  const mapSaved = useQuery({ queryKey: ["map", 0], enabled: on("mapPreview"), queryFn: () => api<any>("/api/map") });
  const upcoming = (trips.data ?? []).filter((t) => ["UPCOMING", "ONGOING", "PLANNING"].includes(t.status)).slice(0, 3);
  return (
    <div className="page-enter">
      <Onboarding />
      {on("suggestions") && <Suggestions />}
      {(on("overview") || on("trips")) && (
        <div className="mt-8 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          {on("overview") && (
            <div className="rounded-3xl bg-navy p-6 text-white">
              <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-xl"><BarChart3 className="size-5 text-accent" />Your travel so far</h2><Link href="/stats" className="text-xs text-white/60 hover:text-white">Full statistics →</Link></div>
              {stats.isLoading ? <Skeleton className="mt-4 h-20 bg-white/10" /> : (
                <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {[["Countries", stats.data?.countriesVisited], ["Cities", stats.data?.citiesVisited], ["Places visited", stats.data?.placesVisited], ["Saved places", stats.data?.savedPlaces]].map(([k, v]) => (
                    <div key={k as string}><dd className="text-4xl font-semibold tracking-tight">{v ?? 0}</dd><dt className="text-xs text-white/60">{k}</dt></div>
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
      {on("saved") && (
        <section className="mt-10"><h2 className="mb-3 text-2xl">Your saved places nearby</h2>
          {savedNear.isLoading ? <Skeleton className="h-40" /> : savedNear.data?.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{savedNear.data.slice(0, 6).map((s: any) => <PlaceCard key={s.id} compact place={fromSaved(s)} />)}</div>
            : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nothing saved within {radiusKm} km yet. Use <b>Add place</b> or the bookmark on any card.</p>}
        </section>
      )}
      {on("mapPreview") && (
        <section className="mt-10"><div className="mb-3 flex items-end justify-between"><h2 className="text-2xl">Around you</h2><Link href="/map" className="text-sm text-muted hover:text-ink">Open My Map →</Link></div>
          <MapView className="h-64 overflow-hidden rounded-3xl border border-line md:h-80" markers={[{ id: "_o", lat: loc.lat, lng: loc.lng, origin: true, title: "You are here" }, ...(mapSaved.data?.places ?? []).filter((p: any) => Math.abs(p.lat - loc.lat) < 1 && Math.abs(p.lng - loc.lng) < 1).map((p: any) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: p.category?.color }))]} center={loc} zoom={12} fit={false} radiusM={radiusKm * 1000} /></section>
      )}
      {on("trending") && (
        <section className="mt-10"><h2 className="flex items-center gap-2 text-2xl"><TrendingUp className="size-5 text-accent" />Trending destinations</h2>
          <Notice tone="info" className="mt-3">Routiq doesn&apos;t show trending destinations because no reliable, permitted trend data source is configured — and it won&apos;t make numbers up. Record social buzz yourself with tags and links on any place.</Notice></section>
      )}
    </div>
  );
}
