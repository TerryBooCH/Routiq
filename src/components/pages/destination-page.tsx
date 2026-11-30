"use client";
import { useQuery } from "@tanstack/react-query";
import { Info, Sparkles } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Badge, Button, ErrorNote, Notice, Skeleton } from "@/components/ui";
import { useLocation } from "@/components/providers";
import { PlaceCard, fromDiscover } from "@/components/place/place-card";
import { api } from "@/lib/client/api";

const SECTIONS: { id: string; title: string; categories: string; preset?: string }[] = [
  { id: "attr", title: "Famous attractions", categories: "landmarks,museums" }, { id: "food", title: "Popular restaurants", categories: "restaurants" }, { id: "local", title: "Local food", categories: "local_food,street_food" },
  { id: "nature", title: "Nature & scenery", categories: "parks,viewpoints,beaches" }, { id: "shop", title: "Shopping & markets", categories: "shopping,markets" }, { id: "act", title: "Activities", categories: "theme_parks,entertainment,unique" }, { id: "hist", title: "Historical attractions", categories: "historical,religious" },
];

export default function DestinationPage() { return <Suspense fallback={<Skeleton className="m-8 h-96" />}><Destination /></Suspense>; }

function Destination() {
  const sp = useSearchParams(); const { loc, radiusKm } = useLocation();
  const name = sp.get("name") ?? loc.label; const lat = Number(sp.get("lat") ?? loc.lat); const lng = Number(sp.get("lng") ?? loc.lng); const r = Math.max(radiusKm, 10);
  const qs = (c: string) => `lat=${lat}&lng=${lng}&radiusKm=${r}&categories=${c}&limit=12`;
  const [armed, setArmed] = useState(false);
  const queries = SECTIONS.map((s) => ({ s, q: useQuery({ queryKey: ["discover", "dest", s.id, lat, lng, r], enabled: armed, queryFn: () => api<any>(`/api/discover?${qs(s.categories)}`), staleTime: 300_000 }) })); // eslint-disable-line react-hooks/rules-of-hooks
  const [brief, setBrief] = useState<any>(null); const [bBusy, setBBusy] = useState(false); const [bErr, setBErr] = useState<unknown>(null);
  const all = queries.flatMap((x) => x.q.data?.items ?? []);
  const err = queries.find((x) => x.q.data?.error)?.q.data?.error;
  const loading = queries.some((x) => x.q.isLoading);
  const card = useMemo(() => {
    const uniq = [...new Map(all.map((i: any) => [i.googlePlaceId, i])).values()] as any[];
    if (!uniq.length) return null;
    const pct = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 100);
    const withHours = uniq.filter((i) => i.openNow != null).length;
    return [
      { k: "Variety", v: pct(queries.filter((x) => (x.q.data?.items.length ?? 0) >= 3).length / SECTIONS.length), how: `How many of the ${SECTIONS.length} sections below returned at least 3 places.` },
      { k: "Well-known places", v: pct(uniq.filter((i) => i.notable).length / Math.min(uniq.length, 30) / 0.4), how: "Share of places that have a Wikipedia/Wikidata entry (a free proxy for notability; 40% or more scores 100)." },
      { k: "Density", v: pct(uniq.length / (SECTIONS.length * 12)), how: "How many places OpenStreetMap lists in this radius, relative to a full page per section." },
      { k: "Opening-hours coverage", v: pct(withHours / uniq.length), how: "Share of places whose opening hours are recorded on the map." },
    ];
  }, [all.length]); // eslint-disable-line
  async function getBrief() { setBBusy(true); setBErr(null); try { setBrief(await api("/api/destination/brief", { body: { name } })); } catch (e) { setBErr(e); } setBBusy(false); }
  return (
    <div className="mx-auto max-w-[1300px] px-4 py-6 md:px-8 md:py-8">
      <p className="text-sm text-muted">Destination guide</p><h1 className="text-4xl md:text-6xl">{name}</h1>
      <p className="mt-1 text-muted">Everything within {r} km of the selected point, ranked with Routiq&apos;s transparent score.</p>
      {err && <Notice className="mt-4"><b>Nearby places unavailable.</b> {err.message}</Notice>}
      {!armed && <div className="mt-6 rounded-3xl border border-dashed border-line bg-surface px-6 py-8 text-center"><p className="font-medium">Build the guide for {name}</p><p className="mx-auto mt-1 max-w-md text-sm text-muted">Runs a handful of free OpenStreetMap lookups (about 1 per second) the first time, then remembers them for 30 minutes.</p><Button className="mt-4" variant="primary" onClick={() => setArmed(true)}>Load destination guide</Button></div>}
      <section className="mt-8 rounded-3xl border border-line bg-surface p-6"><div className="flex items-start justify-between gap-3"><div><h2 className="text-2xl">Destination scorecard</h2><p className="text-sm text-muted">Routiq evaluation computed from OpenStreetMap data — not a review score (OpenStreetMap has no ratings).</p></div><Badge tone="navy">Routiq</Badge></div>
        {loading ? <Skeleton className="mt-4 h-32" /> : card ? <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{card.map((c) => <li key={c.k}><div className="flex items-baseline justify-between"><span className="text-sm font-medium">{c.k}</span><span className="font-display text-2xl">{c.v ?? "n/a"}</span></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-accent" style={{ width: `${c.v ?? 0}%` }} /></div><p className="mt-1.5 flex gap-1 text-[11px] text-muted"><Info className="mt-0.5 size-3 shrink-0" />{c.how}</p></li>)}</ul> : <p className="mt-4 text-sm text-muted">Not enough map data to score this destination{err ? " (Google unavailable)" : ""}. Scores are never invented.</p>}
      </section>
      <section className="mt-6 rounded-3xl border border-line bg-surface p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-2xl"><Sparkles className="size-5 text-accent" />AI orientation <Badge tone="warn">unverified</Badge></h2><p className="text-sm text-muted">Budget, transport, seasons and day trips from the AI&apos;s general knowledge. Subjective scores are estimates, not measurements.</p></div><Button onClick={getBrief} loading={bBusy}>{brief ? "Regenerate" : "Generate AI brief"}</Button></div>
        <ErrorNote error={bErr} />
        {brief && <div className="mt-4 space-y-3 text-sm"><p>{brief.summary}</p><div className="grid gap-3 md:grid-cols-3">{[["Budget", brief.budget], ["Transport", brief.transport], ["Seasons", brief.seasons]].map(([k, v]) => <div key={k} className="rounded-2xl bg-surface2 p-3"><div className="text-xs font-medium uppercase tracking-wide text-muted">{k}</div><p className="mt-1">{v}</p></div>)}</div>
          {brief.dayTrips.length > 0 && <div><span className="text-xs font-medium uppercase tracking-wide text-muted">Possible day trips</span><div className="mt-1 flex flex-wrap gap-1.5">{brief.dayTrips.map((d: string) => <Badge key={d}>{d}</Badge>)}</div></div>}
          <div className="flex flex-wrap gap-2">{Object.entries(brief.scores).map(([k, v]) => <Badge key={k}>{k} ~{v as number}/5 (AI estimate)</Badge>)}</div><p className="text-xs text-muted">{brief.disclaimer}</p></div>}
      </section>
      {queries.map(({ s, q }) => (
        <section key={s.id} className="mt-10"><h2 className="mb-3 text-2xl">{s.title}</h2>
          {q.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-64" />)}</div> : q.data?.items.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{q.data.items.slice(0, 4).map((i: any) => <PlaceCard key={i.googlePlaceId} place={fromDiscover(i)} />)}</div> : <p className="rounded-2xl border border-dashed border-line px-4 py-5 text-sm text-muted">No results.</p>}
        </section>
      ))}
    </div>
  );
}
