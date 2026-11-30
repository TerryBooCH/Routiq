"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Chip, Dialog, Empty, ErrorNote, Field, Input, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { TagInput } from "@/components/place/shared";
import { api, fmtDate, flag } from "@/lib/client/api";
import { countries, CURRENCIES } from "@/lib/client/countries";

const TONE: Record<string, "accent" | "good" | "neutral" | "navy" | "warn"> = { PLANNING: "warn", UPCOMING: "accent", ONGOING: "good", COMPLETED: "neutral", ARCHIVED: "neutral" };

export function TripsPage() {
  const [filter, setFilter] = useState("ALL"); const [create, setCreate] = useState(false); const [archived, setArchived] = useState(false);
  const q = useQuery({ queryKey: ["trips", archived], queryFn: () => api<any[]>(`/api/trips${archived ? "?archived=1" : ""}`) });
  const trips = (q.data ?? []).filter((t) => filter === "ALL" || t.status === filter);
  return (
    <div className="mx-auto max-w-[1300px] px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-4xl md:text-5xl">My Trips</h1><p className="mt-1 text-muted">Plan days, optimise routes, track spending.</p></div>
        <div className="flex gap-2"><Link href="/assistant?plan=1" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><Sparkles className="size-4 text-accent" />Plan with AI</Link><Button variant="primary" onClick={() => setCreate(true)}><Plus className="size-4" />New trip</Button></div>
      </div>
      <div className="no-scrollbar mt-5 flex gap-2 overflow-x-auto">{["ALL", "PLANNING", "UPCOMING", "ONGOING", "COMPLETED"].map((s) => <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>{s === "ALL" ? "All" : s[0] + s.slice(1).toLowerCase()}</Chip>)}<Chip active={archived} onClick={() => setArchived(!archived)}>Show archived</Chip></div>
      <ErrorNote error={q.error} />
      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {q.isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-60" />)}
        {trips.map((t) => (
          <Link key={t.id} href={`/trips/${t.id}`} className="group overflow-hidden rounded-3xl border border-line bg-surface transition hover:-translate-y-0.5 hover:shadow-card" data-testid="trip-card">
            <div className="relative h-32 overflow-hidden bg-navy">
              {t.cover ? <img src={t.cover} alt="" className="size-full object-cover" /> : <div className="size-full" style={{ background: `radial-gradient(circle at 80% 20%, var(--accent), transparent 55%), linear-gradient(135deg, var(--navy), #1d3a52)` }} />}
              <div className="absolute left-4 top-4 flex gap-1.5"><Badge tone={TONE[t.status]}>{t.status.toLowerCase()}</Badge>{t.isDemo && <Badge>Sample</Badge>}</div>
              <div className="absolute bottom-3 right-4 text-5xl opacity-90">{flag(t.countryCode)}</div>
            </div>
            <div className="p-5"><h2 className="text-2xl leading-tight">{t.name}</h2><p className="mt-1 text-sm text-muted">{t.cities.join(" · ") || t.country}</p>
              <div className="mt-4 flex items-center justify-between text-sm"><span>{fmtDate(t.startDate, { day: "numeric", month: "short" })} – {fmtDate(t.endDate)}</span><span className="text-muted">{t.days} days · {t.stops} stops</span></div></div>
          </Link>
        ))}
      </div>
      {!q.isLoading && !trips.length && <div className="mt-6"><Empty title="No trips here" action={<Button variant="primary" onClick={() => setCreate(true)}>Create a trip</Button>}>Create a trip, then fill each day with places from your saved list or from Explore.</Empty></div>}
      <TripDialog open={create} onClose={() => setCreate(false)} />
    </div>
  );
}

export function TripDialog({ open, onClose, trip }: { open: boolean; onClose: () => void; trip?: any }) {
  const router = useRouter(); const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState<any>(null);
  const v = f ?? { name: trip?.name ?? "", countryCode: trip?.country?.code ?? "", cities: trip?.cities ?? [], startDate: trip?.startDate ?? "", endDate: trip?.endDate ?? "", travellers: trip?.travellers ?? 1, budget: trip?.budget ?? "", currency: trip?.currency ?? "SGD", mode: trip?.mode ?? "MAX_COVERAGE", status: trip?.storedStatus ?? "PLANNING", timezone: trip?.timezone ?? "", notes: trip?.notes ?? "", transportNotes: trip?.transportNotes ?? "" };
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const set = (p: any) => setF({ ...v, ...p });
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    const country = countries().find((c) => c.code === v.countryCode);
    const body = { name: v.name, countryCode: v.countryCode || undefined, countryName: country?.name, cities: v.cities, startDate: v.startDate, endDate: v.endDate, travellers: Number(v.travellers) || 1, budget: v.budget === "" ? null : Number(v.budget), currency: v.currency, mode: v.mode, status: v.status, timezone: v.timezone || undefined, notes: v.notes || null, transportNotes: v.transportNotes || null };
    try {
      if (trip) { await api(`/api/trips/${trip.id}`, { method: "PATCH", body }); toast("Trip updated"); qc.invalidateQueries({ queryKey: ["trip", trip.id] }); }
      else { const t = await api("/api/trips", { body }); toast("Trip created"); router.push(`/trips/${t.id}`); }
      qc.invalidateQueries({ queryKey: ["trips"] }); setF(null); onClose();
    } catch (err) { setError(err); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={() => { setF(null); onClose(); }} title={trip ? "Edit trip" : "New trip"} wide>
      <form onSubmit={go} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Trip name" className="sm:col-span-2"><Input value={v.name} onChange={(e) => set({ name: e.target.value })} required autoFocus placeholder="Japan Winter 2026" /></Field>
          <Field label="Country"><Select value={v.countryCode} onChange={(e) => set({ countryCode: e.target.value })}><option value="">—</option>{countries().map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
          <Field label="Status"><Select value={v.status} onChange={(e) => set({ status: e.target.value })}>{["PLANNING", "UPCOMING", "ONGOING", "COMPLETED", "ARCHIVED"].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</Select></Field>
          <Field label="Start date"><Input type="date" required value={v.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: v.endDate && v.endDate >= e.target.value ? v.endDate : e.target.value })} /></Field>
          <Field label="End date"><Input type="date" required min={v.startDate} value={v.endDate} onChange={(e) => set({ endDate: e.target.value })} /></Field>
          <Field label="Cities" className="sm:col-span-2"><TagInput value={v.cities} onChange={(cities) => set({ cities })} placeholder="Tokyo, Kyoto…" /></Field>
          <Field label="Travellers"><Input type="number" min={1} value={v.travellers} onChange={(e) => set({ travellers: e.target.value })} /></Field>
          <Field label="Budget"><div className="flex gap-2"><Input type="number" min={0} value={v.budget} onChange={(e) => set({ budget: e.target.value })} /><Select className="w-28" value={v.currency} onChange={(e) => set({ currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div></Field>
          <Field label="Planning style" hint="Maximum Coverage packs more in; Balanced leaves room."><Select value={v.mode} onChange={(e) => set({ mode: e.target.value })}><option value="MAX_COVERAGE">Maximum Coverage</option><option value="BALANCED">Balanced</option></Select></Field>
          <Field label="Timezone" hint="Auto-detected from the country if blank (IANA, e.g. Asia/Tokyo)."><Input value={v.timezone} onChange={(e) => set({ timezone: e.target.value })} placeholder="Asia/Tokyo" /></Field>
          <Field label="Transport notes" className="sm:col-span-2"><Textarea value={v.transportNotes} onChange={(e) => set({ transportNotes: e.target.value })} placeholder="JR Pass, airport transfers…" /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{trip ? "Save changes" : "Create trip"}</Button></div>
      </form>
    </Dialog>
  );
}
