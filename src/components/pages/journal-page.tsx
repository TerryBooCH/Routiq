"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Download, MapPin, Pencil, Plus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Badge, Button, Dialog, Empty, ErrorNote, Field, Input, Segmented, Select, Skeleton, Stars, Textarea, useConfirm, useToast } from "@/components/ui";
import { TagInput } from "@/components/place/shared";
import { api, fmtDate, flag } from "@/lib/client/api";

type Item = { kind: "entry" | "visit"; id: string; date: string; title: string; body?: string | null; rating?: number | null; photos: { id: string; url: string }[]; tags: string[]; trip?: string | null; country?: string | null; countryCode?: string | null; place?: { id: string; name: string }; raw: any };

export function JournalPage() {
  const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const [view, setView] = useState<"timeline" | "trip" | "country" | "gallery">("timeline"); const [q, setQ] = useState(""); const [editing, setEditing] = useState<any | "new" | null>(null);
  const data = useQuery({ queryKey: ["journal", q], queryFn: () => api<{ entries: any[]; visits: any[] }>(`/api/journal${q ? `?q=${encodeURIComponent(q)}` : ""}`) });
  const items: Item[] = [
    ...(data.data?.entries ?? []).map((e): Item => ({ kind: "entry", id: e.id, date: e.entryDate, title: e.title, body: e.body, photos: e.photos, tags: e.tags, trip: e.tripName, countryCode: e.countryCode, raw: e })),
    ...(data.data?.visits ?? []).map((v): Item => ({ kind: "visit", id: v.id, date: v.visitedAt, title: v.place.name, body: [v.experience, v.highlights && `Highlights: ${v.highlights}`, v.remember && `Remember: ${v.remember}`].filter(Boolean).join("\n\n"), rating: v.rating, photos: v.photos, tags: v.tags, trip: v.tripName, countryCode: v.place.country?.code, country: v.place.country?.name, place: v.place, raw: v })),
  ].sort((a, b) => +new Date(b.date) - +new Date(a.date));
  const groupBy = (key: (i: Item) => string) => Object.entries(items.reduce<Record<string, Item[]>>((m, i) => { (m[key(i)] ??= []).push(i); return m; }, {}));
  const photos = items.flatMap((i) => i.photos.map((p) => ({ ...p, item: i })));
  const refresh = () => qc.invalidateQueries({ queryKey: ["journal"] });

  const card = (i: Item) => (
    <article key={i.kind + i.id} className="rounded-3xl border border-line bg-surface p-5" data-testid="journal-item">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><div className="flex items-center gap-2 text-xs text-muted"><span>{fmtDate(i.date)}</span><Badge tone={i.kind === "visit" ? "good" : "accent"}>{i.kind === "visit" ? "Visit" : "Entry"}</Badge>{i.trip && <Badge>{i.trip}</Badge>}{i.countryCode && <span>{flag(i.countryCode)}</span>}</div>
          <h3 className="mt-1 text-2xl">{i.place ? <Link href={`/places/${i.place.id}`} className="inline-flex items-center gap-1.5 hover:text-accent"><MapPin className="size-4 text-accent" />{i.title}</Link> : i.title}</h3></div>
        <div className="flex items-center gap-1">{i.rating ? <Stars value={i.rating} /> : null}{i.kind === "entry" && <><Button size="icon" variant="ghost" aria-label="Edit entry" onClick={() => setEditing(i.raw)}><Pencil className="size-4" /></Button><Button size="icon" variant="ghost" aria-label="Delete entry" onClick={async () => { if (await confirm("Delete this journal entry?")) { await api(`/api/journal/${i.id}`, { method: "DELETE" }); refresh(); toast("Entry deleted"); } }}><Trash2 className="size-4" /></Button></>}</div>
      </div>
      {i.body && <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-ink/85">{i.body}</p>}
      {i.photos.length > 0 && <div className="mt-3 flex gap-2 overflow-x-auto">{i.photos.map((p) => <img key={p.id} src={p.url} alt="" loading="lazy" className="h-28 rounded-xl object-cover" />)}</div>}
      {i.tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{i.tags.map((t) => <Badge key={t}>#{t}</Badge>)}</div>}
    </article>
  );
  return (
    <div className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-4xl md:text-5xl">Travel Journal</h1><p className="mt-1 text-muted">Everything you&apos;ve experienced — entries and place visits in one timeline.</p></div>
        <div className="flex gap-2"><a href="/api/journal/export" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><Download className="size-4" />Export</a><Button variant="primary" onClick={() => setEditing("new")}><Plus className="size-4" />New entry</Button></div></div>
      <div className="mt-6 flex flex-wrap items-center gap-3"><div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input className="pl-9" placeholder="Search your memories…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search journal" /></div>
        <Segmented value={view} onChange={setView} label="Journal view" options={[{ value: "timeline", label: "Timeline" }, { value: "trip", label: "By trip" }, { value: "country", label: "By country" }, { value: "gallery", label: "Gallery" }]} /></div>
      <ErrorNote error={data.error} />
      <div className="mt-6 space-y-5">
        {data.isLoading && <Skeleton className="h-40" />}
        {view === "timeline" && items.map(card)}
        {view === "trip" && groupBy((i) => i.trip ?? "No trip").map(([k, list]) => <section key={k}><h2 className="mb-3 text-2xl">{k}</h2><div className="space-y-4">{list.map(card)}</div></section>)}
        {view === "country" && groupBy((i) => (i.countryCode ? `${flag(i.countryCode)} ${i.country ?? i.countryCode}` : "Unassigned")).map(([k, list]) => <section key={k}><h2 className="mb-3 text-2xl">{k}</h2><div className="space-y-4">{list.map(card)}</div></section>)}
        {view === "gallery" && (photos.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">{photos.map((p) => <img key={p.id} src={p.url} alt={p.item.title} loading="lazy" className="aspect-square w-full rounded-2xl object-cover" />)}</div> : <Empty icon={<Camera className="size-5" />} title="No photos yet">Attach photos to journal entries or visits and they&apos;ll gather here.</Empty>)}
        {!data.isLoading && !items.length && view !== "gallery" && <Empty title={q ? "No matches" : "Your journal is empty"} action={!q && <Button variant="primary" onClick={() => setEditing("new")}>Write the first entry</Button>}>Log visits from any place, or write free-form entries about a trip or a moment.</Empty>}
      </div>
      <EntryDialog entry={editing} onClose={() => setEditing(null)} onDone={() => { refresh(); toast("Saved"); }} />
      {node}
    </div>
  );
}

function EntryDialog({ entry, onClose, onDone }: { entry: any | "new" | null; onClose: () => void; onDone: () => void }) {
  const isNew = entry === "new"; const e = isNew || !entry ? {} : entry;
  const trips = useQuery({ queryKey: ["trips"], enabled: !!entry, queryFn: () => api<any[]>("/api/trips") });
  const [f, setF] = useState<any>(null); const v = f ?? { title: e.title ?? "", body: e.body ?? "", entryDate: (e.entryDate ?? new Date().toISOString()).slice(0, 10), tripId: e.tripId ?? "", tags: e.tags ?? [] };
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const file = useRef<HTMLInputElement>(null);
  async function save(ev: React.FormEvent) {
    ev.preventDefault(); setBusy(true); setError(null);
    try {
      const body = { title: v.title, body: v.body, entryDate: v.entryDate, tripId: v.tripId || null, tags: v.tags };
      const saved = isNew ? await api("/api/journal", { body }) : await api(`/api/journal/${e.id}`, { method: "PATCH", body });
      const files = file.current?.files; const id = isNew ? saved.id : e.id;
      if (files) for (const fl of Array.from(files)) { const fd = new FormData(); fd.append("file", fl); fd.append("attach", `journal:${id}`); await api("/api/uploads", { body: fd }); }
      setF(null); onDone(); onClose();
    } catch (err) { setError(err); }
    setBusy(false);
  }
  return (
    <Dialog open={!!entry} onClose={() => { setF(null); onClose(); }} title={isNew ? "New journal entry" : "Edit entry"} wide>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Title" className="sm:col-span-2"><Input required value={v.title} onChange={(x) => setF({ ...v, title: x.target.value })} autoFocus /></Field>
          <Field label="Date"><Input type="date" required value={v.entryDate} onChange={(x) => setF({ ...v, entryDate: x.target.value })} /></Field>
          <Field label="Trip"><Select value={v.tripId} onChange={(x) => setF({ ...v, tripId: x.target.value })}><option value="">—</option>{trips.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field></div>
        <Field label="Story"><Textarea rows={8} value={v.body} onChange={(x) => setF({ ...v, body: x.target.value })} placeholder="What happened? What do you want to remember?" /></Field>
        <Field label="Tags"><TagInput value={v.tags} onChange={(tags) => setF({ ...v, tags })} /></Field>
        <Field label="Photos"><input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="block w-full text-sm text-muted file:mr-3 file:rounded-xl file:border file:border-line file:bg-surface file:px-3 file:py-2 file:text-sm" /></Field>
        <ErrorNote error={error} /><div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save entry</Button></div>
      </form>
    </Dialog>
  );
}
