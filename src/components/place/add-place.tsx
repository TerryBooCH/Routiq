"use client";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Link2, Loader2, MapPin, PenLine, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Dialog, ErrorNote, Field, Input, Notice, Segmented, Select, Textarea, useToast } from "@/components/ui";
import { useLocation } from "@/components/providers";
import { ApiError, api, fmtDist, PRICE, STATUS_LABEL } from "@/lib/client/api";
import { TagInput, Thumb, type Draft, type DupMatch } from "./shared";
import { parseCoordinatesClient } from "@/lib/client/coords";

type Tab = "search" | "link" | "manual";

export function AddPlaceDialog({ open, onClose, draft: initial, onSaved }: { open: boolean; onClose: () => void; draft?: Draft | null; onSaved?: (place: any) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { loc } = useLocation();
  const [tab, setTab] = useState<Tab>("search");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dups, setDups] = useState<DupMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<{ id: string; name: string }[]>("/api/categories"), enabled: open, staleTime: 60_000 });
  useEffect(() => { if (open) { setDraft(initial ?? null); setDups(null); setError(null); } }, [open, initial]);

  async function save(opts: { force?: boolean; mergeIntoId?: string } = {}) {
    if (!draft) return;
    setBusy(true); setError(null);
    try {
      const r = await api("/api/places", { body: { ...draft, tags: draft.tags ?? [], statuses: draft.statuses ?? ["WANT_TO_VISIT"], ...opts } });
      qc.invalidateQueries({ queryKey: ["places"] }); qc.invalidateQueries({ queryKey: ["discover"] }); qc.invalidateQueries({ queryKey: ["tags"] });
      toast(r.merged ? "Merged into existing place" : "Saved to My Places");
      onSaved?.(r.place); onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDups(e.body.duplicates); else setError(e);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onClose={onClose} title={draft ? "Review & save" : "Add a place"} wide>
      {!draft && (
        <div className="space-y-4">
          <Segmented value={tab} onChange={setTab} label="How to add" options={[{ value: "search", label: <><Search className="size-3.5" />Search Google</> }, { value: "link", label: <><Link2 className="size-3.5" />Paste link</> }, { value: "manual", label: <><PenLine className="size-3.5" />Manual / coordinates</> }]} />
          {tab === "search" && <SearchTab center={loc} onPick={setDraft} />}
          {tab === "link" && <LinkTab onDraft={setDraft} />}
          {tab === "manual" && <ManualTab onDraft={setDraft} center={loc} />}
        </div>
      )}
      {draft && !dups && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl bg-surface2 p-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface"><MapPin className="size-5 text-accent" /></div>
            <div className="min-w-0"><div className="truncate font-medium">{draft.name}</div><div className="truncate text-xs text-muted">{draft.address ?? `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`}</div>
              {draft.googlePlaceId && <Badge className="mt-1">Google Place linked</Badge>}</div>
            {!initial && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setDraft(null)}>Change</Button>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Category"><Select value={draft.categoryName ?? ""} onChange={(e) => setDraft({ ...draft, categoryName: e.target.value || null })}>
              <option value="">Auto-detect</option>{cats.data?.map((c) => <option key={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Status"><Select value={draft.statuses?.[0] ?? "WANT_TO_VISIT"} onChange={(e) => setDraft({ ...draft, statuses: [e.target.value] })}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Address"><Input value={draft.address ?? ""} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></Field>
          </div>
          <Field label="Tags"><TagInput value={draft.tags ?? []} onChange={(tags) => setDraft({ ...draft, tags })} /></Field>
          <Field label="Notes"><Textarea value={draft.notes ?? ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Why do you want to go? Anything to remember?" /></Field>
          <ErrorNote error={error} />
          <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => save()}>Save place</Button></div>
        </div>
      )}
      {draft && dups && (
        <div className="space-y-4">
          <Notice><div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-warn" />This looks like a place you already have</div><p className="mt-1 text-muted">Merge to keep a single record (your tags, status and notes are combined), or save it separately.</p></Notice>
          <ul className="space-y-2">
            {dups.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-3">
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{d.name}</div><div className="truncate text-xs text-muted">{d.address}</div>
                  <div className="mt-1 flex flex-wrap gap-1">{d.reasons.map((r) => <Badge key={r} tone="warn">{r}</Badge>)}</div></div>
                <Button size="sm" variant="primary" loading={busy} onClick={() => save({ mergeIntoId: d.id })}>Merge into this</Button>
              </li>
            ))}
          </ul>
          <ErrorNote error={error} />
          <div className="flex justify-end gap-2"><Button onClick={() => setDups(null)}>Back</Button><Button loading={busy} onClick={() => save({ force: true })}>Keep both</Button></div>
        </div>
      )}
    </Dialog>
  );
}

function SearchTab({ center, onPick }: { center: { lat: number; lng: number }; onPick: (d: Draft) => void }) {
  const [q, setQ] = useState(""); const [results, setResults] = useState<any[] | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState<unknown>(null);
  const usage = useQuery({ queryKey: ["g-usage"], queryFn: () => api<any>("/api/google/usage"), staleTime: 15_000 });
  const b = usage.data?.buckets.find((x: any) => x.id === "places_search");
  // Explicit search only (button / Enter): typing never triggers a billable Google call.
  async function run(e: React.FormEvent) {
    e.preventDefault(); if (q.trim().length < 2) return; setLoading(true); setError(null);
    try { setResults((await api(`/api/google/search?q=${encodeURIComponent(q)}&lat=${center.lat}&lng=${center.lng}&radiusKm=50`)).items); usage.refetch(); } catch (err) { setError(err); setResults(null); }
    setLoading(false);
  }
  async function pick(r: any) {
    let d: Draft | null = null;
    try { d = (await api(`/api/google/details/${r.googlePlaceId}`)).draft; } catch { /* fall back to the search result we already have (no extra lookup) */ }
    onPick(d ?? { name: r.name, lat: r.lat, lng: r.lng, address: r.address, googlePlaceId: r.googlePlaceId, gRating: r.rating, gReviewCount: r.reviewCount, gPriceLevel: r.priceLevel, gTypes: r.types, countryCode: r.countryCode, country: r.country, city: r.city });
  }
  return (
    <div className="space-y-3">
      <form onSubmit={run} className="flex gap-2"><div className="relative flex-1"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input autoFocus className="pl-9" placeholder="Restaurant, landmark, hotel…  then press Enter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Google Places" /></div>
        <Button type="submit" variant="primary" loading={loading} disabled={q.trim().length < 2}>Search</Button></form>
      {b && <p className="text-xs text-muted">1 Google lookup per search · {b.usedMonth}/{b.monthly} used this month. Saving a result uses 1 more (to fetch its details).</p>}
      {error ? <Notice tone="warn">{(error as Error).message}<br /><span className="text-muted">You can still add places via a pasted link or manually.</span></Notice> : null}
      {results && !results.length && <p className="py-4 text-center text-sm text-muted">No results.</p>}
      <ul className="max-h-[48dvh] space-y-1.5 overflow-y-auto">
        {results?.map((r) => (
          <li key={r.googlePlaceId}>
            <button onClick={() => pick(r)} className="flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-surface2">
              <Thumb url={r.photoUrl} name={r.name} className="size-14 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{r.name}</div><div className="truncate text-xs text-muted">{r.address}</div>
                <div className="mt-0.5 flex gap-2 text-xs text-muted">{r.rating != null && <span>★ {r.rating} ({r.reviewCount?.toLocaleString()})</span>}{r.priceLevel != null && <span>{PRICE[r.priceLevel]}</span>}<span>{fmtDist(distance(center, r))}</span></div></div>
              {r.saved && <Badge tone="good">Saved</Badge>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
const distance = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => { const R = 6371000, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

function LinkTab({ onDraft }: { onDraft: (d: Draft) => void }) {
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const [warn, setWarn] = useState<string[]>([]);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { const r = await api("/api/places/from-url", { body: { url: url.trim() } }); setWarn(r.warnings); onDraft(r.draft); } catch (err) { setError(err); }
    setBusy(false);
  }
  return (
    <form onSubmit={go} className="space-y-3">
      <Field label="Google Maps link" hint="Share links (maps.app.goo.gl), place URLs and coordinate URLs are supported."><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://maps.app.goo.gl/…" autoFocus /></Field>
      <ErrorNote error={error} />{warn.map((w) => <Notice key={w}>{w}</Notice>)}
      <Button type="submit" variant="primary" loading={busy} disabled={!url.trim()}>Look up place</Button>
    </form>
  );
}

function ManualTab({ onDraft, center }: { onDraft: (d: Draft) => void; center: { lat: number; lng: number } }) {
  const [name, setName] = useState(""); const [coords, setCoords] = useState(""); const [address, setAddress] = useState(""); const [err, setErr] = useState("");
  function go(e: React.FormEvent) {
    e.preventDefault();
    const c = coords.trim() ? parseCoordinatesClient(coords) : { lat: center.lat, lng: center.lng };
    if (!c) { setErr("Enter coordinates like “35.6586, 139.7454”."); return; }
    onDraft({ name: name.trim(), lat: c.lat, lng: c.lng, address: address || null });
  }
  return (
    <form onSubmit={go} className="space-y-3">
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
      <Field label="Coordinates" hint="Latitude, longitude. Leave empty to use the current Explore location." error={err}><Input value={coords} onChange={(e) => { setCoords(e.target.value); setErr(""); }} placeholder="35.6586, 139.7454" inputMode="decimal" /></Field>
      <Field label="Address (optional)"><Input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
      <Button type="submit" variant="primary" disabled={!name.trim()}>Continue</Button>
    </form>
  );
}
