"use client";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FolderPlus, Globe2, Map as MapIcon, Plus, Search, Upload, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Chip, Dialog, Empty, ErrorNote, Field, Input, Segmented, Select, Skeleton, Tabs, Textarea, useToast } from "@/components/ui";
import { MapView } from "@/components/map";
import { api, cn, STATUS_LABEL } from "@/lib/client/api";
import { AddPlaceDialog } from "./add-place";
import { ImportDialog } from "./import-dialog";
import { PlaceCard, fromSaved } from "./place-card";
import { catColor } from "./shared";

export function PlacesPage() {
  const toast = useToast(); const qc = useQueryClient();
  const [tab, setTab] = useState<"places" | "collections">("places");
  const [q, setQ] = useState(""); const [status, setStatus] = useState<string[]>([]); const [category, setCategory] = useState(""); const [tag, setTag] = useState(""); const [country, setCountry] = useState(""); const [sort, setSort] = useState("recent");
  const [view, setView] = useState<"grid" | "map">("grid");
  const [add, setAdd] = useState(false); const [imp, setImp] = useState(false); const [newCol, setNewCol] = useState(false);
  const qs = new URLSearchParams({ ...(q && { q }), ...(status.length && { status: status.join(",") }), ...(category && { category }), ...(tag && { tag }), ...(country && { country }), sort, pageSize: "36" }).toString();
  const list = useInfiniteQuery({ queryKey: ["places", qs], initialPageParam: 1, queryFn: ({ pageParam }) => api<{ items: any[]; total: number }>(`/api/places?${qs}&page=${pageParam}`), getNextPageParam: (last, all) => (all.flatMap((p) => p.items).length < last.total ? all.length + 1 : undefined) });
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<any[]>("/api/categories") });
  const tags = useQuery({ queryKey: ["tags"], queryFn: () => api<{ tags: { name: string; count: number }[] }>("/api/tags") });
  const map = useQuery({ queryKey: ["map", 1], queryFn: () => api<any>("/api/map?includeDemo=1"), enabled: view === "map" });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const countries = useMemo(() => [...new Map(items.filter((i) => i.countryCode).map((i) => [i.countryCode, i.country])).entries()], [items]);
  const cols = useQuery({ queryKey: ["collections"], queryFn: () => api<any[]>("/api/collections"), enabled: tab === "collections" });

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-4xl md:text-5xl">My Places</h1><p className="mt-1 text-muted">Your personal database — every place you&apos;ve saved, planned or visited.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setImp(true)}><Upload className="size-4" />Import</Button>
          <a href="/api/places/export" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><Download className="size-4" />Export CSV</a>
          {tab === "places" ? <Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" />Add place</Button> : <Button variant="primary" onClick={() => setNewCol(true)}><FolderPlus className="size-4" />New collection</Button>}
        </div>
      </div>
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ id: "places", label: "All places", count: total || undefined }, { id: "collections", label: "Collections" }]} /></div>

      {tab === "places" && (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 sm:max-w-sm"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input className="pl-9" placeholder="Search name, address, tag, note…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search saved places" /></div>
            <Select className="w-40" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.data?.map((c) => <option key={c.id}>{c.name}</option>)}</Select>
            <Select className="w-40" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag"><option value="">All tags</option>{tags.data?.tags.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}</Select>
            <Select className="w-40" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country"><option value="">All countries</option>{countries.map(([c, n]) => <option key={c} value={c!}>{n}</option>)}</Select>
            <Select className="w-36" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="recent">Recently added</option><option value="name">Name</option><option value="rating">Google rating</option></Select>
            <div className="ml-auto"><Segmented value={view} onChange={setView} label="View" options={[{ value: "grid", label: "Grid" }, { value: "map", label: <><MapIcon className="size-3.5" />Map</> }]} /></div>
          </div>
          <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
            {Object.entries(STATUS_LABEL).map(([k, v]) => <Chip key={k} active={status.includes(k)} onClick={() => setStatus(status.includes(k) ? status.filter((s) => s !== k) : [...status, k])}>{v}</Chip>)}
            {(status.length > 0 || q || category || tag || country) && <Button size="sm" variant="ghost" onClick={() => { setStatus([]); setQ(""); setCategory(""); setTag(""); setCountry(""); }}><X className="size-3.5" />Clear</Button>}
          </div>
          <ErrorNote error={list.error} />
          {view === "map" ? (
            <MapView className="mt-5 h-[65dvh] overflow-hidden rounded-3xl border border-line" markers={(map.data?.places ?? items).filter((p: any) => !status.length || p.statuses?.some((s: string) => status.includes(s))).map((p: any) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: catColor(p.category?.name) }))} onSelect={(id) => (location.href = `/places/${id}`)} />
          ) : (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {list.isLoading && Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-72" />)}
              {items.map((p) => <PlaceCard key={p.id} place={fromSaved(p)} />)}
            </div>
          )}
          {!list.isLoading && !items.length && <div className="mt-6"><Empty icon={<Globe2 className="size-5" />} title="No places yet" action={<div className="flex gap-2"><Button variant="primary" onClick={() => setAdd(true)}>Add your first place</Button><Button onClick={() => setImp(true)}>Import from Google</Button></div>}>Save places from Explore, paste a Google Maps link, import a Takeout export, or add one by hand. You can also load sample data in Settings.</Empty></div>}
          {list.hasNextPage && <div className="mt-6 text-center"><Button loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Load more</Button></div>}
        </>
      )}

      {tab === "collections" && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cols.isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40" />)}
          {cols.data?.map((c) => (
            <Link key={c.id} href={`/collections/${c.id}`} className="group relative overflow-hidden rounded-3xl border border-line bg-surface p-5 transition hover:shadow-card">
              <div className="absolute -right-6 -top-6 size-28 rounded-full bg-accent/10 transition group-hover:scale-125" />
              <div className="relative"><div className="flex items-center gap-2"><h2 className="text-2xl">{c.name}</h2>{c.isDemo && <Badge>Sample</Badge>}</div>
                <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted">{c.description}</p>
                <div className="mt-4 flex items-center gap-2 text-sm"><Badge tone="navy">{c.count} places</Badge>{c.tags.slice(0, 2).map((t: string) => <Badge key={t}>{t}</Badge>)}</div></div>
            </Link>
          ))}
          {cols.data && !cols.data.length && <div className="sm:col-span-2 lg:col-span-3"><Empty icon={<FolderPlus className="size-5" />} title="No collections yet" action={<Button variant="primary" onClick={() => setNewCol(true)}>Create a collection</Button>}>Group places into things like “Japan Winter 2026” or “Singapore Food Bucket List”.</Empty></div>}
        </div>
      )}
      <AddPlaceDialog open={add} onClose={() => setAdd(false)} />
      <ImportDialog open={imp} onClose={() => setImp(false)} />
      <NewCollection open={newCol} onClose={() => setNewCol(false)} onDone={() => { qc.invalidateQueries({ queryKey: ["collections"] }); toast("Collection created"); }} />
    </div>
  );
}

function NewCollection({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(""); const [description, setDescription] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  async function go(e: React.FormEvent) { e.preventDefault(); setBusy(true); setError(null); try { await api("/api/collections", { body: { name, description: description || null } }); setName(""); setDescription(""); onDone(); onClose(); } catch (err) { setError(err); } setBusy(false); }
  return (
    <Dialog open={open} onClose={onClose} title="New collection">
      <form onSubmit={go} className="space-y-4"><Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field><Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field><ErrorNote error={error} /><div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create</Button></div></form>
    </Dialog>
  );
}
