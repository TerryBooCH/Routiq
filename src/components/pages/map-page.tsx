"use client";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Globe2, Route as RouteIcon, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Chip, Drawer, Skeleton, Textarea } from "@/components/ui";
import { MapView, type MapMarker, type MapPath } from "@/components/map";
import { AddToTripDialog, usePlaceActions, type CardPlace } from "@/components/place/actions";
import { catColor } from "@/components/place/shared";
import { api, cn, fmtDate, flag, STATUS_LABEL } from "@/lib/client/api";
import { mapsPlace } from "@/lib/client/links";

const COLOR: Record<string, string> = { VISITED: "#2f7d4f", FAVOURITE: "#d4502a", PLANNED: "#0369a1", WANT_TO_VISIT: "#7c3aed", REJECTED: "#94a3b8" };
const primary = (st: string[]) => ["FAVOURITE", "VISITED", "PLANNED", "WANT_TO_VISIT", "REJECTED"].find((s) => st.includes(s)) ?? "WANT_TO_VISIT";

export function MapPage() {
  const [demo, setDemo] = useState(false); const [status, setStatus] = useState<string[]>([]); const [cats, setCats] = useState<string[]>([]); const [trips, setTrips] = useState(true);
  const [sel, setSel] = useState<string | null>(null); const [country, setCountry] = useState<string | null>(null); const [tripDlg, setTripDlg] = useState<CardPlace | null>(null);
  const q = useQuery({ queryKey: ["map", demo ? 1 : 0], queryFn: () => api<any>(`/api/map${demo ? "?includeDemo=1" : ""}`) });
  const stats = useQuery({ queryKey: ["stats", demo ? 1 : 0], queryFn: () => api<any>(`/api/stats${demo ? "?includeDemo=1" : ""}`) });
  const { toggleStatus } = usePlaceActions();
  const all: any[] = q.data?.places ?? [];
  const categories = useMemo(() => [...new Set(all.map((p) => p.category?.name).filter(Boolean))] as string[], [all]);
  const shown = all.filter((p) => (!status.length || p.statuses.some((s: string) => status.includes(s))) && (!cats.length || cats.includes(p.category?.name)));
  const markers: MapMarker[] = shown.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: COLOR[primary(p.statuses)] }));
  const paths: MapPath[] = trips ? (q.data?.trips ?? []).flatMap((t: any) => t.path.map((pts: any[]) => ({ points: pts, color: "#0e1e2c", dashed: true }))) : [];
  const place = all.find((p) => p.id === sel);
  return (
    <div className="flex h-[calc(100dvh-3.5rem-4rem)] flex-col md:h-[calc(100dvh-4rem)] md:flex-row">
      <aside className="max-h-[38%] shrink-0 space-y-4 overflow-y-auto border-b border-line bg-surface p-4 md:max-h-none md:w-80 md:border-b-0 md:border-r">
        <div><h1 className="text-3xl">My Map</h1><p className="text-sm text-muted">{shown.length} of {all.length} places</p></div>
        <div><div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Status</div><div className="flex flex-wrap gap-1.5">{Object.entries(STATUS_LABEL).map(([k, v]) => <Chip key={k} active={status.includes(k)} onClick={() => setStatus(status.includes(k) ? status.filter((s) => s !== k) : [...status, k])}><span className="size-2 rounded-full" style={{ background: COLOR[k] }} />{v}</Chip>)}</div></div>
        <div><div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Category</div><div className="flex flex-wrap gap-1.5">{categories.map((c) => <Chip key={c} active={cats.includes(c)} onClick={() => setCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c])}><span className="size-2 rounded-full" style={{ background: catColor(c) }} />{c}</Chip>)}</div></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={trips} onChange={(e) => setTrips(e.target.checked)} /><RouteIcon className="size-4 text-muted" />Show trip routes</label>
        {(stats.data?.demoPresent) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={demo} onChange={(e) => setDemo(e.target.checked)} />Include sample data</label>}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted"><Globe2 className="size-3.5" />Countries visited ({stats.data?.countriesVisited ?? 0})</div>
          {stats.isLoading ? <Skeleton className="h-8" /> : stats.data?.countryList.length ? <div className="flex flex-wrap gap-1.5">{stats.data.countryList.map((c: any) => <button key={c.code} onClick={() => setCountry(c.code)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 py-1 text-sm hover:border-accent"><span>{flag(c.code)}</span>{c.name}</button>)}</div> : <p className="text-sm text-muted">No visits recorded yet — mark places as visited to light up your map.</p>}
        </div>
      </aside>
      <div className="relative min-h-0 flex-1">
        {q.isLoading ? <Skeleton className="size-full rounded-none" /> : <MapView className="size-full" markers={markers} paths={paths} selectedId={sel} onSelect={setSel} />}
        {place && (
          <div className="absolute inset-x-3 bottom-3 z-10 mx-auto max-w-md rounded-2xl border border-line bg-surface p-4 shadow-card page-enter md:left-auto md:right-4 md:top-4 md:bottom-auto md:mx-0">
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h2 className="truncate text-xl"><Link href={`/places/${place.id}`} className="hover:text-accent">{place.name}</Link></h2><p className="truncate text-xs text-muted">{[place.category?.name, place.city?.name, place.country?.name].filter(Boolean).join(" · ")}</p></div><button aria-label="Close" onClick={() => setSel(null)} className="text-muted"><X className="size-4" /></button></div>
            <div className="mt-2 flex flex-wrap gap-1.5">{["WANT_TO_VISIT", "FAVOURITE", "REJECTED"].map((s) => <Chip key={s} active={place.statuses.includes(s)} onClick={async () => { await toggleStatus({ key: place.id, name: place.name, lat: place.lat, lng: place.lng, saved: { id: place.id, statuses: place.statuses }, source: "saved" }, s as any); q.refetch(); }}>{STATUS_LABEL[s]}</Chip>)}{place.statuses.includes("VISITED") && <Badge tone="good">Visited</Badge>}{place.statuses.includes("PLANNED") && <Badge tone="accent">Planned</Badge>}</div>
            <div className="mt-3 flex gap-2"><Button size="sm" onClick={() => setTripDlg({ key: place.id, name: place.name, lat: place.lat, lng: place.lng, saved: { id: place.id, statuses: place.statuses }, source: "saved" })}>Add to trip</Button><a className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] hover:bg-surface2" href={mapsPlace(place)} target="_blank" rel="noreferrer">Google Maps<ExternalLink className="size-3" /></a></div>
          </div>
        )}
      </div>
      <AddToTripDialog open={!!tripDlg} onClose={() => setTripDlg(null)} card={tripDlg} />
      <CountryDrawer code={country} onClose={() => setCountry(null)} />
    </div>
  );
}

function CountryDrawer({ code, onClose }: { code: string | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ["country", code], enabled: !!code, queryFn: () => api<any>(`/api/map/country?code=${code}`) });
  const [notes, setNotes] = useState<string | null>(null);
  const d = q.data;
  return (
    <Drawer open={!!code} onClose={onClose} title={d ? <>{flag(d.code)} {d.name}</> : "Country"}>
      {!d ? <div className="p-5"><Skeleton className="h-40" /></div> : (
        <div className="space-y-6 p-5">
          <div className="grid grid-cols-3 gap-2 text-center">{[["Cities", d.citiesVisited.length], ["Visited", d.placesVisited.length], ["Saved", d.placesSaved.length]].map(([k, v]) => <div key={k as string} className="rounded-2xl bg-surface2 p-3"><div className="font-display text-3xl">{v}</div><div className="text-xs text-muted">{k}</div></div>)}</div>
          <p className="text-sm">{d.visited ? <Badge tone="good">Visited</Badge> : <Badge>Not visited yet</Badge>} {d.firstVisit && <span className="text-muted">First visit {fmtDate(d.firstVisit)} · latest {fmtDate(d.lastVisit)}</span>}</p>
          {d.citiesVisited.length > 0 && <section><h3 className="mb-2 text-lg">Cities visited</h3><div className="flex flex-wrap gap-1.5">{d.citiesVisited.map((c: string) => <Badge key={c}>{c}</Badge>)}</div></section>}
          <section><h3 className="mb-2 text-lg">Trips</h3>{d.trips.length ? <ul className="space-y-1">{d.trips.map((t: any) => <li key={t.id}><Link href={`/trips/${t.id}`} className="flex justify-between rounded-xl px-3 py-2 text-sm hover:bg-surface2"><span>{t.name}</span><span className="text-muted">{fmtDate(t.startDate, { month: "short", year: "numeric" })}</span></Link></li>)}</ul> : <p className="text-sm text-muted">None.</p>}</section>
          <section><h3 className="mb-2 text-lg">Places visited</h3><ul className="space-y-0.5 text-sm">{d.placesVisited.map((p: any) => <li key={p.id}><Link href={`/places/${p.id}`} className="hover:text-accent">{p.name}</Link></li>)}{!d.placesVisited.length && <li className="text-muted">None yet.</li>}</ul></section>
          {d.photos.length > 0 && <section><h3 className="mb-2 text-lg">Photos</h3><div className="grid grid-cols-3 gap-1.5">{d.photos.map((u: string) => <img key={u} src={u} alt="" loading="lazy" className="aspect-square rounded-xl object-cover" />)}</div></section>}
          <section><h3 className="mb-2 text-lg">Personal notes</h3><Textarea rows={4} defaultValue={d.notes ?? ""} onChange={(e) => setNotes(e.target.value)} onBlur={async () => { if (notes != null) await api("/api/map/country", { method: "PATCH", body: { code: d.code, notes } }); }} placeholder="Visa tips, favourite memories…" /></section>
        </div>
      )}
    </Drawer>
  );
}
