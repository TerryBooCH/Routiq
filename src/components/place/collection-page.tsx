"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Camera, ImageIcon, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge, Button, Dialog, ErrorNote, Input, Segmented, Select, Skeleton, Textarea, useConfirm, useToast } from "@/components/ui";
import { MapView } from "@/components/map";
import { api } from "@/lib/client/api";
import { PlaceCard, fromSaved } from "./place-card";
import { catColor } from "./shared";

export function CollectionPage({ id }: { id: string }) {
  const qc = useQueryClient(); const router = useRouter(); const toast = useToast(); const { confirm, node } = useConfirm();
  const [sort, setSort] = useState("manual"); const [view, setView] = useState<"grid" | "map">("grid"); const [add, setAdd] = useState(false); const [q, setQ] = useState("");
  const c = useQuery({ queryKey: ["collection", id, sort], queryFn: () => api<any>(`/api/collections/${id}?sort=${sort}`) });
  const search = useQuery({ queryKey: ["places", "col-add", q], enabled: add, queryFn: () => api<{ items: any[] }>(`/api/places?q=${encodeURIComponent(q)}&pageSize=12`) });
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["collection", id] }); qc.invalidateQueries({ queryKey: ["collections"] }); };
  if (c.isLoading) return <div className="p-8"><Skeleton className="h-40" /></div>;
  if (!c.data) return <div className="p-8"><ErrorNote error={c.error} /></div>;
  const d = c.data; const inCol = new Set(d.places.map((p: any) => p.id));
  const [editing, setEditing] = [false, () => {}]; void editing; void setEditing;
  return (
    <div className="mx-auto max-w-[1300px] px-4 py-6 md:px-8">
      <Link href="/places" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />My Places</Link>
      <div className="relative mt-3 overflow-hidden rounded-3xl bg-navy p-6 text-white md:p-10">
        {d.cover && <img src={d.cover} alt="" className="absolute inset-0 size-full object-cover opacity-40" />}
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl"><div className="flex gap-2">{d.isDemo && <Badge className="bg-white/15 text-white">Sample</Badge>}{d.tags.map((t: string) => <Badge key={t} className="bg-white/15 text-white">{t}</Badge>)}</div>
            <h1 className="mt-2 text-4xl md:text-5xl">{d.name}</h1>
            <input aria-label="Description" defaultValue={d.description ?? ""} placeholder="Add a description…" onBlur={async (e) => { if (e.target.value !== (d.description ?? "")) { await api(`/api/collections/${id}`, { method: "PATCH", body: { description: e.target.value || null } }); refresh(); } }} className="mt-2 w-full bg-transparent text-white/80 placeholder:text-white/40 focus:outline-none" /></div>
          <div className="flex gap-2"><input ref={file} type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append("file", f); fd.append("attach", `collection:${id}`); try { await api("/api/uploads", { body: fd }); refresh(); } catch (er) { toast((er as Error).message, "err"); } }} />
            <Button className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => file.current?.click()}><ImageIcon className="size-4" />Cover</Button>
            <Button variant="danger" onClick={async () => { if (await confirm(`Delete collection “${d.name}”?`, { body: "Places in it are not deleted." })) { await api(`/api/collections/${id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["collections"] }); router.replace("/places"); } }}><Trash2 className="size-4" /></Button></div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2"><span className="text-sm text-muted">{d.places.length} places</span>
        <div className="ml-auto flex gap-2"><Select className="w-40" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="manual">Manual order</option><option value="name">Name</option><option value="rating">Google rating</option><option value="added">Recently added</option></Select>
          <Segmented value={view} onChange={setView} options={[{ value: "grid", label: "Grid" }, { value: "map", label: "Map" }]} /><Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" />Add places</Button></div></div>
      <textarea aria-label="Collection notes" defaultValue={d.notes ?? ""} placeholder="Collection notes…" rows={2} onBlur={async (e) => { if (e.target.value !== (d.notes ?? "")) await api(`/api/collections/${id}`, { method: "PATCH", body: { notes: e.target.value || null } }); }} className="mt-3 w-full rounded-2xl border border-line bg-surface px-4 py-3 text-sm focus:border-accent focus:outline-none" />
      {view === "map" ? <MapView className="mt-4 h-[60dvh] overflow-hidden rounded-3xl border border-line" markers={d.places.map((p: any, i: number) => ({ id: p.id, lat: p.lat, lng: p.lng, label: String(i + 1), title: p.name, color: catColor(p.category?.name) }))} onSelect={(pid) => router.push(`/places/${pid}`)} />
        : <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{d.places.map((p: any) => <div key={p.id} className="relative"><PlaceCard place={fromSaved(p)} /><button aria-label={`Remove ${p.name} from collection`} className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-bad" onClick={async () => { await api(`/api/collections/${id}/places`, { method: "DELETE", body: { placeIds: [p.id] } }); refresh(); }}><Trash2 className="size-3.5" /></button></div>)}</div>}
      <Dialog open={add} onClose={() => setAdd(false)} title="Add places to collection">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your places…" autoFocus aria-label="Search your places" />
        <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto">{search.data?.items.filter((p) => !inCol.has(p.id)).map((p) => <li key={p.id}><button className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left hover:bg-surface2" onClick={async () => { await api(`/api/collections/${id}/places`, { body: { placeIds: [p.id] } }); refresh(); toast(`Added ${p.name}`); }}><span><span className="block font-medium">{p.name}</span><span className="text-xs text-muted">{p.city ?? p.address}</span></span><Plus className="size-4" /></button></li>)}</ul>
      </Dialog>
      {node}
    </div>
  );
}
