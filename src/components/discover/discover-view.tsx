"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrefs } from "@/components/prefs";
import { ArrowRight, CalendarPlus, Check, Download, ExternalLink, Link2, Loader2, RefreshCw, Search, X } from "lucide-react";
import { api, ApiError, cn } from "@/lib/client/api";
import { mapsSearch } from "@/lib/itinerary";
import { BALANCE, CATEGORIES, CATEGORY_LABEL, fmtAt, fmtCount, proofLine, scorePlaces, titleCase, toKml, type Category, type CityRef, type PickState, type Ranking, type SavedLink, type Scored, type Tag, type UserPick } from "@/lib/discover";
import { btnPrimary, btnSecondary, inputCls } from "@/components/dialog";
import { Dots, PlaceInput, PlacePhoto, RankBadge, TagChip } from "./bits";
import { LinkDialog } from "./link-dialog";
import { TripDialog } from "./trip-dialog";

const MiniMap = dynamic(() => import("@/components/trip/mini-map").then((m) => m.MiniMap), { ssr: false });

type SavedCity = { city: CityRef; kept: number; names: string[] };
type Answer = { kind: "city"; ranking: Ranking; picks: UserPick[] } | { kind: "country"; name: string };
const FILTERS = ["All", "Must-do", "Trending", "Classic"] as const;
type Filter = (typeof FILTERS)[number];

export const cityHref = (c: Pick<CityRef, "name" | "country">, cat?: Category) => `/discover?${new URLSearchParams({ city: c.country && c.country !== c.name ? `${c.name}, ${c.country}` : c.name, ...(cat && cat !== "sights" ? { cat } : {}) })}`;

export function DiscoverView({ saved }: { saved: SavedCity[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const city = titleCase(params.get("city")?.trim() ?? "");
  const catParam = params.get("cat") as Category | null;
  const cat: Category = catParam && CATEGORIES.includes(catParam) ? catParam : "sights";
  const [linkOpen, setLinkOpen] = useState(false);
  const go = (q: string) => { if (q.trim()) router.push(`/discover?${new URLSearchParams({ city: titleCase(q.trim()) })}`); };

  if (!city) {
    return (
      <div className="page-enter mx-auto max-w-4xl space-y-8 px-5 py-8 sm:px-8 sm:py-12">
        <header>
          <h1 className="text-4xl sm:text-5xl">Where to?</h1>
          <p className="mt-2 text-muted">Type a city to see what everyone goes to, or a country to see its top 10.</p>
        </header>
        <SearchBox onGo={go} big autoFocus />
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/discover/compare" className="group flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5 shadow-card hover:border-accent/50"><span><span className="block font-display text-xl font-bold">Compare countries</span><span className="mt-0.5 block text-sm text-muted">Top 10 of each, side by side.</span></span><ArrowRight className="size-5 shrink-0 text-accent" /></Link>
          <button onClick={() => setLinkOpen(true)} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5 text-left shadow-card hover:border-accent/50"><span><span className="block font-display text-xl font-bold">Paste a video link</span><span className="mt-0.5 block text-sm text-muted">Get the places out of a TikTok, YouTube or Instagram video.</span></span><Link2 className="size-5 shrink-0 text-accent" /></button>
        </div>
        {saved.length > 0 && (
          <section aria-labelledby="kept-h">
            <h2 id="kept-h" className="text-2xl">Places you've kept</h2>
            <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface">
              {saved.map((s) => (
                <li key={s.city.key}>
                  <Link href={cityHref(s.city)} className="flex items-center gap-4 px-5 py-3.5 hover:bg-surface2/60">
                    <RankBadge n={s.kept} on className="size-9 border-[3px] text-lg" />
                    <span className="min-w-0 flex-1"><span className="block font-display text-xl font-bold leading-tight">{s.city.name}</span><span className="block truncate text-sm text-muted">{s.names.join(", ")}{s.kept > s.names.length ? ` and ${s.kept - s.names.length} more` : ""}</span></span>
                    <ArrowRight className="size-4 shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <LinkDialog open={linkOpen} onClose={() => setLinkOpen(false)} city={null} onSaved={(c) => { setLinkOpen(false); if (c) router.push(cityHref(c)); router.refresh(); }} />
      </div>
    );
  }
  return <CityView key={city.toLowerCase()} q={city} cat={cat} onGo={go} />;
}

function SearchBox({ onGo, big, autoFocus }: { onGo: (q: string) => void; big?: boolean; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  return (
    <form role="search" className={cn("relative", big ? "w-full" : "w-full sm:w-60")} onSubmit={(e) => { e.preventDefault(); onGo(q); }}>
      <Search className={cn("pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted", big ? "size-5" : "size-4")} />
      <PlaceInput value={q} onChange={setQ} autoFocus={autoFocus} enterKeyHint="search" placeholder={big ? "Osaka, Seoul, Japan…" : "Another city or country"} aria-label="City or country" className={cn(inputCls, "!outline-none", big ? "h-14 pl-11 pr-28 !text-lg" : "pl-10")} />
      {big && <button type="submit" disabled={!q.trim()} className={cn(btnPrimary, "absolute right-2 top-2")}>Search</button>}
    </form>
  );
}

function CityView({ q, cat, onGo }: { q: string; cat: Category; onGo: (q: string) => void }) {
  const router = useRouter();
  const { prefs, setPrefs } = usePrefs();
  const [data, setData] = useState<Partial<Record<Category, Ranking>>>({});
  const [picks, setPicks] = useState<UserPick[]>([]);
  const [errs, setErrs] = useState<Partial<Record<Category, string>>>({});
  const [busy, setBusy] = useState<Category | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"link" | "trip" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const asked = useRef(new Set<string>());

  const load = useCallback(async (c: Category, refresh = false) => {
    if (!refresh && asked.current.has(c)) return;
    asked.current.add(c);
    setBusy(c); setErrs((e) => ({ ...e, [c]: undefined }));
    try {
      const r = await api<Answer>(`/api/discover?${new URLSearchParams({ city: q, cat: c, ...(refresh ? { refresh: "1" } : {}) })}`);
      if (r.kind === "country") { router.replace(`/discover/compare?${new URLSearchParams({ c: r.name })}`); return; }
      setData((d) => ({ ...d, [c]: r.ranking })); setPicks(r.picks);
    } catch (e) { asked.current.delete(c); setErrs((x) => ({ ...x, [c]: e instanceof Error ? e.message : "Something went wrong" })); }
    finally { setBusy((b) => (b === c ? null : b)); }
  }, [q, router]);
  useEffect(() => { void load(cat); setFilter("All"); setOpen(null); }, [cat, load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);

  const ranking = data[cat];
  const city = ranking?.city ?? Object.values(data)[0]?.city ?? null;
  const balance = prefs.discoverBalance;
  const places = useMemo(() => (ranking ? scorePlaces(ranking, picks, balance) : []), [ranking, picks, balance]);
  const saving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setBalance = (n: number) => {
    setPrefs({ ...prefs, discoverBalance: n });
    if (saving.current) clearTimeout(saving.current);
    saving.current = setTimeout(() => { api("/api/settings", { method: "PUT", body: { prefs: { discoverBalance: n } } }).catch(() => setToast("Couldn't save that. Check your connection.")); }, 500);
  };
  const numbered = useMemo(() => places.map((p, i) => ({ p, n: i + 1 })), [places]);
  const shown = numbered.filter(({ p }) => filter === "All" || p.tag === (filter as Tag));
  const live = shown.filter(({ p }) => p.state !== "skip"), skipped = shown.filter(({ p }) => p.state === "skip");
  const kept = picks.filter((p) => p.state === "keep");
  const tags = new Set(places.map((p) => p.tag));

  const setState = async (p: Scored, state: PickState) => {
    if (!city) return;
    const before = picks;
    const next: UserPick = { placeKey: p.key, name: p.name, category: cat, state, lat: p.lat, lng: p.lng, blurb: p.blurb, area: p.area, photo: p.photo, links: p.links };
    setPicks((xs) => (xs.some((x) => x.placeKey === p.key && x.category === cat) ? xs.map((x) => (x.placeKey === p.key && x.category === cat ? { ...x, state } : x)) : [...xs, next]));
    if (state === "skip" && open === p.key) setOpen(null);
    try { await api("/api/discover/picks", { method: "PUT", body: { city, items: [{ key: p.key, name: p.name, category: cat, lat: p.lat, lng: p.lng, blurb: p.blurb.slice(0, 200), area: p.area.slice(0, 80), photo: p.photo, state }] } }); }
    catch (e) { setPicks(before); setToast(e instanceof ApiError ? e.message : "Couldn't save that. Check your connection."); }
  };
  const drop = (k: UserPick) => {
    setPicks((xs) => xs.map((x) => (x === k ? { ...x, state: "none" } : x)));
    if (city) api("/api/discover/picks", { method: "PUT", body: { city, items: [{ key: k.placeKey, name: k.name, category: k.category, lat: k.lat, lng: k.lng, blurb: k.blurb, area: k.area, photo: k.photo, state: "none" }] } }).catch(() => { setPicks((xs) => xs.map((x) => (x.placeKey === k.placeKey && x.category === k.category ? { ...x, state: "keep" } : x))); setToast("Couldn't save that. Check your connection."); });
  };
  const download = () => {
    if (!city) return;
    const url = URL.createObjectURL(new Blob([toKml(`${city.name} places`, kept)], { type: "application/vnd.google-earth.kml+xml" }));
    const a = document.createElement("a"); a.href = url; a.download = `${city.key.split("|")[0]}-places.kml`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setToast("Saved. In Google My Maps: Create a new map, then Import, and pick this file.");
  };
  const reveal = (id: string) => { setFilter("All"); setOpen(id); requestAnimationFrame(() => document.getElementById(`place-${id}`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })); };

  const title = city?.name ?? q.split(",")[0];
  return (
    <div className="page-enter mx-auto max-w-[1240px] space-y-5 px-4 pb-28 pt-6 sm:px-8 sm:pt-8 xl:pb-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-4xl sm:text-5xl">{title}</h1>
          <p className="mt-1.5 text-muted">{ranking ? sourcesLine(ranking) : "What everyone goes to, and why."}</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <SearchBox onGo={onGo} />
          <Link href={`/discover/compare${city ? `?${new URLSearchParams({ c: city.country })}` : ""}`} className={cn(btnSecondary, "h-11 flex-1 sm:flex-none")}>Compare countries</Link>
          <button onClick={() => setDialog("link")} disabled={!city} className={cn(btnPrimary, "h-11 flex-1 sm:flex-none")}><Link2 className="size-4" />Paste a video link</button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl bg-surface2 p-1" role="tablist" aria-label="Kind of place">
          {CATEGORIES.map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} onClick={() => router.replace(`/discover?${new URLSearchParams({ city: q, ...(c === "sights" ? {} : { cat: c }) })}`, { scroll: false })}
              className={cn("h-10 rounded-xl px-5 text-base transition", cat === c ? "bg-surface font-bold text-ink shadow-sm" : "font-medium text-ink/75 hover:text-ink")}>{CATEGORY_LABEL[c]}</button>
          ))}
        </div>
        {places.length > 0 && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Show">
            {FILTERS.filter((f) => f === "All" || tags.has(f)).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={cn("h-10 shrink-0 rounded-full border px-4 text-[15px] font-semibold transition", filter === f ? "border-ink bg-ink text-bg" : "border-line bg-surface hover:bg-surface2")}>{f}</button>
            ))}
          </div>
        )}
      </div>

      {ranking && <SourceNotes r={ranking} />}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label={`${CATEGORY_LABEL[cat]} in ${title}`} aria-busy={busy === cat} className="relative min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {!ranking && !errs[cat] && <Loading q={title} />}
          {!ranking && errs[cat] && (
            <div className="p-8 text-center"><p className="font-semibold">{errs[cat]}</p><button onClick={() => void load(cat)} className={cn(btnSecondary, "mt-4")}><RefreshCw className="size-4" />Try again</button></div>
          )}
          {ranking && places.length === 0 && <p className="p-8 text-center text-muted">Nothing found for {CATEGORY_LABEL[cat].toLowerCase()} in {title}. {ranking.sources.guides.state === "on" ? "It may be too small a place for the guides." : "Travel guides would help here: add the free key in Settings."}</p>}
          {ranking && places.length > 0 && (
            <>
              <Balance value={balance} onChange={setBalance} buzz={ranking.sources.videos.state === "on" && ranking.sources.videos.total > 0} off={ranking.sources.videos.state === "off"} />
              <ol>
                {live.map(({ p, n }, i) => (
                  <PlaceRow key={p.key} first={i === 0} last={i === live.length - 1 && !skipped.length} p={p} n={n} r={ranking} cat={cat} open={open === p.key} onToggle={() => setOpen(open === p.key ? null : p.key)} onKeep={() => void setState(p, p.state === "keep" ? "none" : "keep")} onSkip={() => void setState(p, "skip")} />
                ))}
                {skipped.map(({ p }, i) => (
                  <li key={p.key} className="relative flex items-center gap-3 border-b border-line/70 px-4 py-1 text-muted last:border-0">
                    <Rail first={!live.length && i === 0} last={i === skipped.length - 1} />
                    <span className="relative hidden w-[42px] justify-center sm:flex" aria-hidden><span className="size-3.5 rounded-full border-[3px] border-muted/60 bg-surface" /></span>
                    <span className="min-w-0 flex-1 truncate">Skipped {p.name}</span>
                    <button onClick={() => void setState(p, "none")} className="h-11 rounded-lg px-3 text-[15px] font-semibold text-accent hover:bg-surface2">Undo</button>
                  </li>
                ))}
              </ol>
              {shown.length === 0 && <p className="p-8 text-center text-muted">No places like that here.</p>}
            </>
          )}
        </section>

        <aside className="min-w-0 space-y-4 xl:sticky xl:top-6">
          {ranking && live.length > 0 && (
            <MiniMap className="h-[300px] !rounded-2xl sm:h-[360px]" route={false} onPick={reveal}
              pins={live.map(({ p, n }) => ({ id: p.key, lat: p.lat, lng: p.lng, kind: "rank" as const, n, on: p.state === "keep", label: p.name, sub: p.blurb }))} />
          )}
          {kept.length > 0 && (
            <section aria-label="Places you kept" className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
              <h2 className="text-2xl">{kept.length} kept in {title}</h2>
              <ul className="flex flex-wrap gap-1.5">
                {kept.map((k) => (
                  <li key={`${k.category}:${k.placeKey}`} className="flex items-center rounded-lg bg-surface2 pl-2.5 text-sm font-semibold">{k.name}<button onClick={() => drop(k)} aria-label={`Remove ${k.name}`} className="grid size-8 place-items-center text-muted hover:text-ink"><X className="size-3.5" /></button></li>
                ))}
              </ul>
              <button onClick={() => setDialog("trip")} className={cn(btnPrimary, "hidden h-12 w-full text-base xl:inline-flex")}><CalendarPlus className="size-4" />Add to a trip</button>
              <button onClick={download} className={cn(btnSecondary, "h-11 w-full")}><Download className="size-4" />Save a file for Google My Maps</button>
            </section>
          )}
          {ranking && places.length > 0 && (
            <div className="space-y-2 text-sm text-muted">
              <p><b className="text-ink">Famous</b> counts guides and Wikipedia readers. <b className="text-ink">Buzz</b> counts videos from the past 12 months, plus links you paste. Both are out of the most popular place here.</p>
              {ranking.unplaced.length > 0 && <p>Left out because they couldn't be found on a map: {ranking.unplaced.join(", ")}.</p>}
              <p>Checked {new Date(ranking.checkedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}. <button onClick={() => void load(cat, true)} disabled={busy === cat} className="inline-flex items-center gap-1 font-semibold text-accent hover:underline disabled:opacity-60">{busy === cat ? <><Loader2 className="size-3.5 animate-spin" />Looking again…</> : "Look again"}</button></p>
            </div>
          )}
        </aside>
      </div>

      {kept.length > 0 && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur md:left-[260px] xl:hidden">
          <div className="flex items-center gap-3 px-4 py-2.5 sm:px-8"><span className="flex-1 font-display text-xl font-bold">{kept.length} kept</span><button onClick={() => setDialog("trip")} className={cn(btnPrimary, "h-11")}><CalendarPlus className="size-4" />Add to a trip</button></div>
        </div>
      )}
      {toast && <div role="status" className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-center text-sm font-semibold text-bg shadow-2xl xl:bottom-6">{toast}</div>}

      <LinkDialog open={dialog === "link"} onClose={() => setDialog(null)} city={city}
        onSaved={(c, n, now) => { setDialog(null); if (now) setPicks(now); setToast(c && city && c.key !== city.key ? `Kept ${n} in ${c.name}` : `Kept ${n} place${n === 1 ? "" : "s"}`); }} />
      {city && <TripDialog open={dialog === "trip"} onClose={() => setDialog(null)} city={city} places={kept} />}
    </div>
  );
}

function sourcesLine(r: Ranking): string {
  const s = r.sources, parts = [
    s.guides.total > 1 ? `${s.guides.total} travel guides` : s.guides.total === 1 ? "Wikivoyage" : "",
    s.wiki.total ? "Wikipedia" : "", s.videos.total ? `${s.videos.total} videos from the past year` : "",
  ].filter(Boolean);
  return parts.length ? `Ranked from ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}.` : "What everyone goes to, and why.";
}

/** What's missing from this ranking, and how to get it. Quiet when everything answered. */
function SourceNotes({ r }: { r: Ranking }) {
  const s = r.sources;
  const off = [s.guides.state === "off" && "how many travel guides name each place", s.videos.state === "off" && "which places are trending on YouTube", s.ai.state === "off" && "new places the guides mention"].filter(Boolean) as string[];
  const failed = [s.guides.state === "failed" && `Travel guides: ${s.guides.reason}.`, s.videos.state === "failed" && `YouTube: ${s.videos.reason}.`, s.ai.state === "failed" && `AI: ${s.ai.reason}.`, s.wiki.state === "failed" && `Wikipedia: ${s.wiki.reason}.`].filter(Boolean) as string[];
  if (!off.length && !failed.length) return null;
  return (
    <div className="space-y-1 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
      {off.length > 0 && <p>Free keys can also show {off.length > 1 ? `${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}` : off[0]}. <Link href="/settings#discover" className="font-semibold text-accent hover:underline">Add them in Settings</Link></p>}
      {failed.map((f) => <p key={f} className="text-warn">{f}</p>)}
    </div>
  );
}

function Loading({ q }: { q: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 1200); return () => clearTimeout(t); }, []);
  return (
    <div>
      <p className={cn("flex items-center gap-2 border-b border-line px-5 py-4 text-sm transition-opacity", slow ? "opacity-100" : "opacity-0")} role="status"><Loader2 className="size-4 shrink-0 animate-spin text-accent" />Reading guides and videos about {q}. The first time takes up to a minute; after that it opens straight away.</p>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex animate-pulse items-center gap-3 border-b border-line/70 px-4 py-3.5 motion-reduce:animate-none" aria-hidden><span className="hidden size-[42px] rounded-full bg-surface2 sm:block" /><span className="h-[72px] w-24 rounded-lg bg-surface2" /><span className="flex-1 space-y-2"><span className="block h-5 w-1/3 rounded bg-surface2" /><span className="block h-4 w-2/3 rounded bg-surface2" /></span></div>
      ))}
    </div>
  );
}

const LINK_NAME: Record<SavedLink["source"], string> = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram", screenshot: "Screenshot", text: "Caption" };

/** Your mix of the two scores. Moving it reorders the list and the map straight away, and is remembered for every city. */
function Balance({ value, onChange, buzz, off }: { value: number; onChange: (n: number) => void; buzz: boolean; off: boolean }) {
  const words = value === 0 ? "Only Famous" : value === 100 ? "Only Buzz" : value < 40 ? "Mostly Famous" : value > 60 ? "Mostly Buzz" : "Even mix";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface2/50 px-4 py-2.5 text-sm">
      <label htmlFor="balance" className="font-semibold">Order by</label>
      <div className={cn("flex min-w-[220px] flex-1 items-center gap-3 sm:max-w-[340px]", !buzz && "opacity-50")}>
        <span className="font-semibold text-accent">Famous</span>
        <input id="balance" type="range" min={0} max={100} step={5} value={value} disabled={!buzz} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={words} className="h-11 min-w-0 flex-1 cursor-pointer accent-accent disabled:cursor-not-allowed" />
        <span className="font-semibold text-sage">Buzz</span>
      </div>
      {buzz
        ? <span className="flex items-center gap-2 text-muted">{words}{value !== BALANCE && <button onClick={() => onChange(BALANCE)} className="font-semibold text-accent hover:underline">Reset</button>}</span>
        : <span className="text-muted">{off ? <>Only Famous for now. Buzz needs the <Link href="/settings#discover" className="font-semibold text-accent hover:underline">free YouTube key</Link>.</> : "Only Famous this time: YouTube didn't answer."}</span>}
    </div>
  );
}

/** The rail the badges sit on: starts at the first badge, ends at the last. */
function Rail({ first, last }: { first: boolean; last: boolean }) {
  if (first && last) return null;
  return <span aria-hidden className={cn("absolute left-[35px] hidden w-1 bg-rail sm:block", first ? "top-1/2" : "top-0", last ? "bottom-1/2" : "-bottom-px")} />;
}

function PlaceRow({ first, last, p, n, r, cat, open, onToggle, onKeep, onSkip }: { first: boolean; last: boolean; p: Scored; n: number; r: Ranking; cat: Category; open: boolean; onToggle: () => void; onKeep: () => void; onSkip: () => void }) {
  const kept = p.state === "keep";
  const [all, setAll] = useState(false);
  return (
    <li id={`place-${p.key}`} className="relative scroll-mt-20 border-b border-line/70 last:border-0">
      <div className="relative flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3.5 lg:flex-nowrap">
        <Rail first={first} last={last && !open} />
        <RankBadge n={n} on={kept} className="relative hidden sm:grid" />
        <span className="relative shrink-0">
          <PlacePhoto photo={p.photo} category={cat} name={p.name} className="h-[72px] w-24" />
          <RankBadge n={n} on={kept} className="absolute -left-1.5 -top-1.5 !size-8 border-[3px] !text-base sm:hidden" />
        </span>
        <div className="min-w-0 flex-1 pl-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h2 className="text-[22px]">{p.name}</h2><TagChip tag={p.tag} /></div>
          {p.blurb && <p className="mt-0.5 text-[15px] leading-snug text-ink/80">{p.blurb}</p>}
          <button onClick={onToggle} aria-expanded={open} className="-ml-1 mt-0.5 rounded px-1 py-1 text-left text-sm font-semibold text-accent hover:underline">{open ? "Hide why" : proofLine(p, r.sources)}</button>
        </div>
        <div className="flex w-full items-center justify-between gap-3 lg:w-auto">
          <div className="space-y-1.5"><Dots label="Famous" n={p.famous} tone="accent" /><Dots label="Buzz" n={p.buzz} tone="sage" /></div>
          <div className="flex gap-1">
            <button onClick={onKeep} aria-pressed={kept} aria-label={kept ? `${p.name} is kept. Undo` : `Keep ${p.name}`} className={cn("inline-flex h-11 w-20 items-center justify-center gap-1 rounded-xl border border-accent text-[15px] font-bold transition", kept ? "bg-accent text-accentink" : "text-accent hover:bg-accent/10")}>{kept && <Check className="size-4" />}{kept ? "Kept" : "Keep"}</button>
            <button onClick={onSkip} aria-label={`Skip ${p.name}`} className="h-11 rounded-xl px-2.5 text-[15px] font-semibold text-muted hover:bg-surface2 hover:text-ink">Skip</button>
          </div>
        </div>
      </div>
      {open && (
        <div className="relative px-4 pb-4 sm:pl-[70px]">
        {!last && <Rail first={false} last={false} />}
        <div className="grid gap-x-6 gap-y-4 rounded-xl bg-surface2/70 p-4 text-[15px] sm:grid-cols-2 lg:grid-cols-3">
          {p.guides.length > 0 && (
            <div><h3 className="font-sans text-[15px] font-bold">In {p.guides.length}{r.sources.guides.total > 1 ? ` of ${r.sources.guides.total}` : ""} guide{p.guides.length === 1 && r.sources.guides.total <= 1 ? "" : "s"}</h3>
              <ul className="mt-1 space-y-1">{p.guides.slice(0, all ? 20 : 3).map((g) => <li key={g.url}><Out href={g.url}>{g.title}</Out></li>)}</ul>
              {p.guides.length > 3 && <button onClick={() => setAll(!all)} className="mt-1 text-sm font-semibold text-accent hover:underline">{all ? "Show fewer" : `Show all ${p.guides.length}`}</button>}
            </div>
          )}
          {p.videos.length > 0 && (
            <div><h3 className="font-sans text-[15px] font-bold">In {p.videoCount} of {r.sources.videos.total} recent videos</h3>
              <ul className="mt-1 space-y-1">{p.videos.slice(0, 3).map((v) => <li key={v.url}><Out href={v.url}>{v.title}</Out><span className="block text-[13px] text-muted">{v.at ? `Shown at ${fmtAt(v.at)}, ` : ""}{fmtCount(v.views)} views</span></li>)}</ul>
            </div>
          )}
          <div className="space-y-1">
            <h3 className="font-sans text-[15px] font-bold">{p.area ? `In ${p.area}` : "Where it is"}</h3>
            {p.wiki && <p><Out href={p.wiki.url}>Wikipedia</Out><span className="block text-[13px] text-muted">Read {fmtCount(p.wiki.views)} times in the past month</span></p>}
            <p><Out href={mapsSearch(p.name, r.city.name)}>Open in Google Maps</Out></p>
            {p.photo && <p><Out href={p.photo.page}>Photo source</Out></p>}
            {p.links.map((l) => <p key={l.url || l.title}>{l.url ? <Out href={l.url}>Your {LINK_NAME[l.source]} link</Out> : <span className="text-ink/80">From a {LINK_NAME[l.source].toLowerCase()} you added</span>}</p>)}
          </div>
        </div>
        </div>
      )}
    </li>
  );
}
function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline"><span className="line-clamp-2">{children}<ExternalLink className="ml-1 inline size-3 align-baseline" aria-hidden /></span></a>;
}
