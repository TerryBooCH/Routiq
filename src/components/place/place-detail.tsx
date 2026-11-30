"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Camera, CheckCircle2, ExternalLink, Heart, Merge, Navigation, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge, Button, Chip, Dialog, ErrorNote, Field, Input, Notice, Select, Skeleton, Stars, Textarea, useConfirm, useToast } from "@/components/ui";
import { MapView } from "@/components/map";
import { api, fmtDate, flag, PRICE, STATUS_LABEL } from "@/lib/client/api";
import { weekdayText } from "@/lib/client/hours";
import { mapsDirections, mapsPlace } from "@/lib/client/links";
import { AddToTripDialog, VisitDialog, type CardPlace } from "./actions";
import { catColor, TagInput, Thumb } from "./shared";

export function PlaceDetail({ id }: { id: string }) {
  const router = useRouter(); const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const q = useQuery({ queryKey: ["place", id], queryFn: () => api<any>(`/api/places/${id}`) });
  const cols = useQuery({ queryKey: ["collections"], queryFn: () => api<any[]>("/api/collections") });
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<any[]>("/api/categories") });
  const [visit, setVisit] = useState(false); const [trip, setTrip] = useState(false); const [note, setNote] = useState(""); const [colDlg, setColDlg] = useState(false);
  const [editing, setEditing] = useState(false); const [merge, setMerge] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null); const [uploading, setUploading] = useState(false);
  const p = q.data;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["place", id] }); qc.invalidateQueries({ queryKey: ["places"] }); qc.invalidateQueries({ queryKey: ["map"] }); qc.invalidateQueries({ queryKey: ["stats"] }); };
  const patch = async (body: any, msg?: string) => { try { await api(`/api/places/${id}`, { method: "PATCH", body }); refresh(); if (msg) toast(msg); } catch (e) { toast((e as Error).message, "err"); } };
  if (q.isLoading) return <div className="mx-auto max-w-6xl space-y-4 p-8"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-72" /></div>;
  if (q.error || !p) return <div className="mx-auto max-w-xl p-8"><ErrorNote error={q.error ?? new Error("Not found")} /><Link href="/places" className="mt-4 inline-block text-accent underline">Back to My Places</Link></div>;

  const toggle = (s: string) => patch({ statuses: p.statuses.includes(s) ? (p.statuses.filter((x: string) => x !== s).length ? p.statuses.filter((x: string) => x !== s) : ["WANT_TO_VISIT"]) : [...p.statuses, s] });
  const card: CardPlace = { key: p.id, name: p.name, lat: p.lat, lng: p.lng, googlePlaceId: p.googlePlaceId, saved: { id: p.id, statuses: p.statuses }, source: "saved", category: p.category?.name };
  const hours = weekdayText(p.hours);
  async function upload(f: File) { setUploading(true); const fd = new FormData(); fd.append("file", f); fd.append("attach", `place:${id}`); try { await api("/api/uploads", { body: fd }); refresh(); toast("Photo added"); } catch (e) { toast((e as Error).message, "err"); } setUploading(false); }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <Link href="/places" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />My Places</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><Badge style={{ background: catColor(p.category?.name) + "22", color: catColor(p.category?.name) }}>{p.category?.name ?? "Uncategorised"}</Badge>{p.origin === "DEMO" && <Badge>Sample data</Badge>}{p.googlePlaceId?.startsWith("osm:") && <Badge>OpenStreetMap linked</Badge>}</div>
          <h1 className="mt-2 text-4xl md:text-5xl">{p.name}</h1>
          <p className="mt-1 text-muted">{flag(p.countryCode)} {[p.address, p.city, p.country].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" · ") || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setVisit(true)}><CheckCircle2 className="size-4" />Log visit</Button>
          <Button onClick={() => setTrip(true)}><Plus className="size-4" />Add to trip</Button>
          <a href={mapsDirections(p)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><Navigation className="size-4" />Directions</a>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {Object.entries(STATUS_LABEL).map(([k, v]) => <Chip key={k} active={p.statuses.includes(k)} onClick={() => toggle(k)}>{k === "FAVOURITE" && <Heart className="size-3.5" />}{v}</Chip>)}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-8">
          <section>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-2xl">Photos</h2><div><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /><Button size="sm" loading={uploading} onClick={() => fileRef.current?.click()}><Camera className="size-4" />Add photo</Button></div></div>
            {p.photos.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{p.photos.map((ph: any) => <img key={ph.id} src={ph.url} alt={ph.caption ?? `Photo of ${p.name}`} loading="lazy" className="aspect-square w-full rounded-2xl object-cover" />)}</div>
              : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Your own photos live here.</p>}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-2xl">Visits <span className="text-base text-muted">({p.visits.length})</span></h2><Button size="sm" onClick={() => setVisit(true)}><Plus className="size-4" />Add visit</Button></div>
            {p.visits.length ? <ul className="space-y-3">{p.visits.map((v: any) => (
              <li key={v.id} className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex items-center justify-between gap-2"><div className="font-medium">{fmtDate(v.visitedAt)}</div><div className="flex items-center gap-2">{v.rating && <Stars value={v.rating} />}<Button size="icon" variant="ghost" aria-label="Delete visit" onClick={async () => { if (await confirm("Delete this visit?")) { await api(`/api/visits/${v.id}`, { method: "DELETE" }); refresh(); } }}><Trash2 className="size-4" /></Button></div></div>
                {v.experience && <p className="mt-2 whitespace-pre-wrap text-sm">{v.experience}</p>}
                {v.highlights && <p className="mt-2 text-sm"><b>Highlights:</b> {v.highlights}</p>}{v.remember && <p className="mt-1 text-sm"><b>Remember:</b> {v.remember}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted">{v.companions.length > 0 && <span>with {v.companions.join(", ")}</span>}{v.spend != null && <span>· spent {v.spend} {v.currency}</span>}{v.tags.map((t: string) => <Badge key={t}>{t}</Badge>)}</div>
              </li>))}</ul> : <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">No visits yet. Visits are separate from the place, so you can log as many as you like.</p>}
          </section>

          <section>
            <h2 className="mb-3 text-2xl">Notes</h2>
            <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!note.trim()) return; await api(`/api/places/${id}/notes`, { body: { body: note } }); setNote(""); refresh(); }}><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a private note…" aria-label="New note" /><Button type="submit">Add</Button></form>
            <ul className="mt-3 space-y-2">{p.notes.map((n: any) => <li key={n.id} className="flex items-start justify-between gap-3 rounded-xl bg-surface2 px-3.5 py-2.5 text-sm"><span className="whitespace-pre-wrap">{n.body}</span><button aria-label="Delete note" className="text-muted hover:text-bad" onClick={async () => { await api(`/api/notes/${n.id}`, { method: "DELETE" }); refresh(); }}><Trash2 className="size-4" /></button></li>)}</ul>
          </section>
        </div>

        <aside className="space-y-6">
          <MapView className="h-56 overflow-hidden rounded-3xl border border-line" markers={[{ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: catColor(p.category?.name) }]} zoom={15} />
          <div className="rounded-3xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between"><h3 className="text-lg">Your details</h3><Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button></div>
            <div className="mb-4"><div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">My rating</div><Stars size={22} value={p.personalRating} onChange={(n) => patch({ personalRating: n || null })} /></div>
            <Field label="Tags" className="mb-4"><TagInput value={p.tags} onChange={(tags) => patch({ tags })} /></Field>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted">Priority</dt><dd>{"★".repeat(p.priority)}<span className="text-line">{"★".repeat(5 - p.priority)}</span></dd></div>
              <div><dt className="text-xs text-muted">Typical visit</dt><dd>{p.visitMinutes} min</dd></div>
              <div><dt className="text-xs text-muted">Est. cost</dt><dd>{p.estCost != null ? `${p.estCost} ${p.costCurrency ?? ""}` : "—"}</dd></div>
              <div><dt className="text-xs text-muted">Website</dt><dd className="truncate">{p.website ? <a className="text-accent underline" href={p.website} target="_blank" rel="noreferrer">{new URL(p.website).hostname}</a> : "—"}</dd></div>
            </dl>
            {p.socialRefs.length > 0 && <div className="mt-3 text-sm"><div className="text-xs text-muted">Social references (added by you)</div><ul className="mt-1 space-y-0.5">{p.socialRefs.map((s: string) => <li key={s} className="truncate">{/^https?:/.test(s) ? <a className="text-accent underline" href={s} target="_blank" rel="noreferrer">{s}</a> : s}</li>)}</ul></div>}
          </div>
          <div className="rounded-3xl border border-line bg-surface p-5">
            <h3 className="mb-1 text-lg">Map data</h3><p className="mb-3 text-xs text-muted">Source: {p.googlePlaceId?.startsWith("osm:") ? "OpenStreetMap contributors" : "your own entry"}. OpenStreetMap has no ratings, reviews or prices, so none are shown.</p>
            {p.gRating != null && <div className="mb-2 text-sm"><b className="text-lg">{p.gRating.toFixed(1)}★</b> <span className="text-muted">{p.gReviewCount?.toLocaleString()} reviews{p.gPriceLevel != null ? ` · ${PRICE[p.gPriceLevel]}` : ""} (imported earlier)</span></div>}
            {hours ? <ul className="space-y-0.5 text-[13px]">{hours.map((h) => <li key={h}>{h}</li>)}</ul> : <p className="text-sm text-muted">Opening hours unavailable.</p>}
            <a href={mapsPlace(p)} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm text-accent hover:underline">Open in Google Maps<ExternalLink className="size-3.5" /></a>
          </div>
          <div className="rounded-3xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between"><h3 className="text-lg">Collections</h3><Button size="sm" onClick={() => setColDlg(true)}><Plus className="size-4" />Add</Button></div>
            {p.collections.length ? <ul className="space-y-1.5">{p.collections.map((c: any) => <li key={c.id} className="flex items-center justify-between"><Link href={`/collections/${c.id}`} className="text-sm hover:text-accent">{c.name}</Link><button aria-label={`Remove from ${c.name}`} className="text-muted hover:text-bad" onClick={async () => { await api(`/api/collections/${c.id}/places`, { method: "DELETE", body: { placeIds: [id] } }); refresh(); }}><Trash2 className="size-4" /></button></li>)}</ul> : <p className="text-sm text-muted">Not in any collection.</p>}
          </div>
          <div className="flex gap-2"><Button onClick={() => setMerge(true)}><Merge className="size-4" />Merge duplicate…</Button><Button variant="danger" onClick={async () => { if (await confirm(`Delete “${p.name}”?`, { body: "Its visits, notes and photos are removed too. Itinerary stops using it become empty." })) { await api(`/api/places/${id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["places"] }); toast("Place deleted"); router.replace("/places"); } }}><Trash2 className="size-4" />Delete</Button></div>
        </aside>
      </div>

      <VisitDialog open={visit} onClose={() => setVisit(false)} card={card} onDone={refresh} />
      <AddToTripDialog open={trip} onClose={() => setTrip(false)} card={card} />
      <Dialog open={colDlg} onClose={() => setColDlg(false)} title="Add to collection">
        <ul className="space-y-1">{cols.data?.filter((c) => !p.collections.some((x: any) => x.id === c.id)).map((c) => <li key={c.id}><button className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left hover:bg-surface2" onClick={async () => { await api(`/api/collections/${c.id}/places`, { body: { placeIds: [id] } }); refresh(); setColDlg(false); toast(`Added to ${c.name}`); }}>{c.name}<Badge>{c.count}</Badge></button></li>)}</ul>
        {!cols.data?.length && <p className="text-sm text-muted">Create a collection from My Places → Collections first.</p>}
      </Dialog>
      <EditDialog open={editing} onClose={() => setEditing(false)} p={p} cats={cats.data ?? []} onSave={async (b) => { await patch(b, "Saved"); setEditing(false); }} />
      <MergeDialog open={merge} onClose={() => setMerge(false)} p={p} onDone={refresh} />
      {node}
    </div>
  );
}

function EditDialog({ open, onClose, p, cats, onSave }: { open: boolean; onClose: () => void; p: any; cats: any[]; onSave: (b: any) => Promise<void> }) {
  const [f, setF] = useState<any>(null);
  const v = f ?? { name: p.name, address: p.address ?? "", categoryName: p.category?.name ?? "", priority: p.priority, visitMinutes: p.visitMinutes, estCost: p.estCost ?? "", costCurrency: p.costCurrency ?? "", website: p.website ?? "", lat: p.lat, lng: p.lng, social: p.socialRefs.join("\n") };
  const [busy, setBusy] = useState(false); const [newCat, setNewCat] = useState("");
  return (
    <Dialog open={open} onClose={() => { setF(null); onClose(); }} title="Edit place" wide>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave({ name: v.name, address: v.address || null, categoryName: newCat || v.categoryName || undefined, priority: Number(v.priority), visitMinutes: Number(v.visitMinutes), estCost: v.estCost === "" ? null : Number(v.estCost), costCurrency: v.costCurrency || null, website: v.website || "", lat: Number(v.lat), lng: Number(v.lng), socialRefs: v.social.split("\n").map((s: string) => s.trim()).filter(Boolean) }); setBusy(false); setF(null); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={v.name} onChange={(e) => setF({ ...v, name: e.target.value })} required /></Field>
          <Field label="Address"><Input value={v.address} onChange={(e) => setF({ ...v, address: e.target.value })} /></Field>
          <Field label="Category"><Select value={v.categoryName} onChange={(e) => setF({ ...v, categoryName: e.target.value })}>{cats.map((c) => <option key={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="…or create a category"><Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="e.g. Rooftop" /></Field>
          <Field label="Priority (1–5)"><Select value={v.priority} onChange={(e) => setF({ ...v, priority: e.target.value })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          <Field label="Typical visit (min)"><Input type="number" min={5} value={v.visitMinutes} onChange={(e) => setF({ ...v, visitMinutes: e.target.value })} /></Field>
          <Field label="Estimated cost"><div className="flex gap-2"><Input type="number" min={0} value={v.estCost} onChange={(e) => setF({ ...v, estCost: e.target.value })} /><Input className="w-24 uppercase" maxLength={3} value={v.costCurrency} onChange={(e) => setF({ ...v, costCurrency: e.target.value.toUpperCase() })} placeholder="SGD" /></div></Field>
          <Field label="Website"><Input type="url" value={v.website} onChange={(e) => setF({ ...v, website: e.target.value })} placeholder="https://" /></Field>
          <Field label="Latitude"><Input type="number" step="any" value={v.lat} onChange={(e) => setF({ ...v, lat: e.target.value })} /></Field>
          <Field label="Longitude"><Input type="number" step="any" value={v.lng} onChange={(e) => setF({ ...v, lng: e.target.value })} /></Field>
        </div>
        <Field label="Social media references" hint="One per line — links or notes you collected (Routiq never scrapes social platforms)."><Textarea value={v.social} onChange={(e) => setF({ ...v, social: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

function MergeDialog({ open, onClose, p, onDone }: { open: boolean; onClose: () => void; p: any; onDone: () => void }) {
  const toast = useToast(); const [q, setQ] = useState("");
  const res = useQuery({ queryKey: ["merge-search", q], enabled: open && q.length > 1, queryFn: () => api<{ items: any[] }>(`/api/places?q=${encodeURIComponent(q)}&pageSize=8`) });
  return (
    <Dialog open={open} onClose={onClose} title={`Merge a duplicate into “${p.name}”`}>
      <Notice tone="info" className="mb-3">Pick the duplicate record. Its visits, notes, photos, tags and collections move here, then it is deleted.</Notice>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for the duplicate…" aria-label="Find duplicate" />
      <ul className="mt-3 space-y-1">{res.data?.items.filter((x) => x.id !== p.id).map((x) => <li key={x.id}><button className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-surface2" onClick={async () => { try { await api(`/api/places/${p.id}/merge`, { body: { sourceId: x.id } }); toast("Merged"); onDone(); onClose(); } catch (e) { toast((e as Error).message, "err"); } }}><span className="min-w-0"><span className="block truncate font-medium">{x.name}</span><span className="block truncate text-xs text-muted">{x.address}</span></span><Badge tone="warn">Merge</Badge></button></li>)}</ul>
    </Dialog>
  );
}
