"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import Link from "next/link";
import { Badge, Notice, Skeleton, Tabs } from "@/components/ui";
import { Expenses } from "@/components/trip/trip-tabs";
import { api } from "@/lib/client/api";

function Bars({ rows, color = "var(--accent)" }: { rows: { name: string; count: number }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (!rows.length) return <p className="text-sm text-muted">No data yet.</p>;
  return <ul className="space-y-2.5">{rows.map((r) => <li key={r.name}><div className="mb-1 flex justify-between text-sm"><span>{r.name}</span><span className="tabular-nums text-muted">{r.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, background: color }} /></div></li>)}</ul>;
}

export function StatsPage() {
  const [demo, setDemo] = useState(false); const [tab, setTab] = useState<"travel" | "spending">("travel");
  const q = useQuery({ queryKey: ["stats", demo ? 1 : 0], queryFn: () => api<any>(`/api/stats${demo ? "?includeDemo=1" : ""}`) });
  const s = q.data;
  const kpi = (k: string, v: React.ReactNode, sub?: string) => <div className="rounded-3xl border border-line bg-surface p-5"><div className="text-xs uppercase tracking-wide text-muted">{k}</div><div className="mt-1 font-display text-5xl" data-testid={`kpi-${k}`}>{v}</div>{sub && <div className="mt-1 text-xs text-muted">{sub}</div>}</div>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-4xl md:text-5xl">Travel Statistics</h1><p className="mt-1 text-muted">Calculated from your real records — nothing is estimated or back-filled.</p></div>
        {s?.demoPresent && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={demo} onChange={(e) => setDemo(e.target.checked)} />Include sample data</label>}</div>
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ id: "travel", label: "Travel" }, { id: "spending", label: "Spending" }]} /></div>
      {tab === "travel" && (q.isLoading ? <Skeleton className="mt-6 h-96" /> : s && (
        <div className="mt-6 space-y-8">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {kpi("Countries", s.countriesVisited)}{kpi("Cities", s.citiesVisited)}{kpi("Places visited", s.placesVisited, `${s.totalVisits} visits recorded`)}{kpi("Trips", s.totalTrips, `${s.completedTrips} completed`)}{kpi("Travel days", s.totalTravelDays)}{kpi("Saved places", s.savedPlaces)}
            {kpi("Distance routed", s.totalDistanceKm != null ? `${s.totalDistanceKm.toLocaleString()} km` : "—", s.distanceNote)}
          </div>
          {s.countryList.length > 0 && <div className="flex flex-wrap gap-2">{s.countryList.map((c: any) => <Badge key={c.code} tone="navy">{c.name}</Badge>)}</div>}
          <div className="grid gap-6 md:grid-cols-3">
            <section className="rounded-3xl border border-line bg-surface p-5"><h2 className="mb-4 text-xl">Most visited countries</h2><Bars rows={s.mostVisitedCountries} /></section>
            <section className="rounded-3xl border border-line bg-surface p-5"><h2 className="mb-4 text-xl">Most visited cities</h2><Bars rows={s.mostVisitedCities} color="var(--navy)" /></section>
            <section className="rounded-3xl border border-line bg-surface p-5"><h2 className="mb-4 text-xl">Favourite categories</h2><Bars rows={s.mostVisitedCategories} color="#0f766e" /></section>
          </div>
          <section className="rounded-3xl border border-line bg-surface p-5"><h2 className="mb-3 text-xl">Favourite destinations</h2>{s.favouriteDestinations.length ? <ul className="grid gap-1 sm:grid-cols-2">{s.favouriteDestinations.map((f: any) => <li key={f.id}><Link href={`/places/${f.id}`} className="flex justify-between rounded-xl px-3 py-2 text-sm hover:bg-surface2"><span>{f.name}</span><span className="text-muted">{[f.city, f.country].filter(Boolean).join(", ")}</span></Link></li>)}</ul> : <p className="text-sm text-muted">Mark places as favourites to see them here.</p>}</section>
          {!s.totalTrips && !s.placesVisited && <Notice tone="info">Nothing recorded yet. Statistics update automatically as you log visits and complete trips. You can also load sample data from Settings to preview this page.</Notice>}
        </div>
      ))}
      {tab === "spending" && <div className="mt-6"><Expenses /></div>}
    </div>
  );
}
