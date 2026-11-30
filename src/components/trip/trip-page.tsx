"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Camera, Hotel, PencilLine, Plane, Trash2, Train, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge, Button, ErrorNote, Notice, Skeleton, Tabs, useConfirm, useToast } from "@/components/ui";
import { api, fmtDate, flag } from "@/lib/client/api";
import { Itinerary } from "./itinerary";
import { Expenses, Prep } from "./trip-tabs";
import { TripDialog } from "./trips-page";

export function TripPage({ id }: { id: string }) {
  const router = useRouter(); const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const [tab, setTab] = useState<"itinerary" | "expenses" | "prep" | "overview">("itinerary"); const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ["trip", id], queryFn: () => api<any>(`/api/trips/${id}`) });
  const cover = useRef<HTMLInputElement>(null);
  if (q.isLoading) return <div className="mx-auto max-w-[1400px] space-y-4 p-8"><Skeleton className="h-48" /><Skeleton className="h-96" /></div>;
  if (!q.data) return <div className="mx-auto max-w-xl p-8"><ErrorNote error={q.error} /><Link href="/trips" className="mt-4 inline-block text-accent underline">Back to trips</Link></div>;
  const t = q.data;
  const stat = (k: string, v: React.ReactNode, sub?: string) => <div className="rounded-2xl bg-white/10 px-4 py-3 backdrop-blur"><div className="text-[11px] uppercase tracking-wide text-white/60">{k}</div><div className="font-display text-2xl">{v}</div>{sub && <div className="truncate text-[11px] text-white/60">{sub}</div>}</div>;
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-4 md:px-8 md:py-6">
      <Link href="/trips" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />My Trips</Link>
      <header className="relative mt-3 overflow-hidden rounded-3xl bg-navy p-6 text-white md:p-8">
        {t.cover ? <img src={t.cover} alt="" className="absolute inset-0 size-full object-cover opacity-35" /> : <div className="absolute inset-0 opacity-60" style={{ background: "radial-gradient(circle at 85% 0%, var(--accent), transparent 50%)" }} />}
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div><div className="flex flex-wrap gap-2"><Badge className="bg-white/15 text-white">{t.status.toLowerCase()}</Badge><Badge className="bg-white/15 text-white">{t.mode === "MAX_COVERAGE" ? "Maximum coverage" : "Balanced"}</Badge>{t.isDemo && <Badge className="bg-white/15 text-white">Sample data</Badge>}</div>
            <h1 className="mt-3 text-4xl leading-tight md:text-5xl">{flag(t.country?.code)} {t.name}</h1>
            <p className="mt-1 text-white/70">{t.cities.join(" · ") || t.country?.name} · {fmtDate(t.startDate, { day: "numeric", month: "short" })} – {fmtDate(t.endDate)} · {t.timezone}</p></div>
          <div className="flex gap-2"><input ref={cover} type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append("file", f); fd.append("attach", `trip:${id}`); try { await api("/api/uploads", { body: fd }); qc.invalidateQueries({ queryKey: ["trip", id] }); } catch (er) { toast((er as Error).message, "err"); } }} />
            <Button className="border-white/20 bg-white/10 text-white hover:bg-white/20" size="icon" aria-label="Set cover image" onClick={() => cover.current?.click()}><Camera className="size-4" /></Button>
            <Button className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => setEdit(true)}><PencilLine className="size-4" />Edit</Button>
            <Button className="border-white/20 bg-white/10 text-white hover:bg-white/20" size="icon" aria-label="Archive trip" onClick={async () => { await api(`/api/trips/${id}`, { method: "PATCH", body: { status: t.storedStatus === "ARCHIVED" ? "PLANNING" : "ARCHIVED" } }); qc.invalidateQueries({ queryKey: ["trips"] }); router.push("/trips"); }}><Archive className="size-4" /></Button>
            <Button variant="danger" size="icon" aria-label="Delete trip" onClick={async () => { if (await confirm(`Delete “${t.name}”?`, { body: "Days, stops, bookings and checklists are deleted. Logged expenses are kept but unlinked from the trip." })) { await api(`/api/trips/${id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["trips"] }); router.replace("/trips"); } }}><Trash2 className="size-4" /></Button></div>
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          {stat("Days", t.dayCount, `${t.nights} nights · ${t.travellers} traveller${t.travellers > 1 ? "s" : ""}`)}{stat("Planned stops", t.totals.plannedStops, `${t.totals.savedLocations} unique places`)}
          {stat("Estimated spend", t.totals.estimatedSpend ? Math.round(t.totals.estimatedSpend).toLocaleString() : "—", "from place cost estimates")}{stat("Spent so far", `${Math.round(t.totals.actualSpend).toLocaleString()} SGD`, t.budget ? `budget ${t.budget.toLocaleString()} ${t.currency}` : "no budget set")}
          {stat("Schedule", t.totals.critical ? `${t.totals.critical} conflict${t.totals.critical > 1 ? "s" : ""}` : t.totals.warnings ? `${t.totals.warnings} warning${t.totals.warnings > 1 ? "s" : ""}` : "All clear", "across all days")}{stat("Bookings", `${t.flights.length + t.accommodations.length + t.transports.length}`, `${t.flights.length} flight${t.flights.length === 1 ? "" : "s"} · ${t.accommodations.length} stay${t.accommodations.length === 1 ? "" : "s"}`)}
        </div>
      </header>
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ id: "itinerary", label: "Itinerary" }, { id: "expenses", label: "Expenses" }, { id: "prep", label: "Preparation" }, { id: "overview", label: "Overview" }]} /></div>
      <div className="mt-6">
        {tab === "itinerary" && <Itinerary trip={t} />}
        {tab === "expenses" && <Expenses trip={t} />}
        {tab === "prep" && <Prep trip={t} />}
        {tab === "overview" && (
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Overview</h2><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-xs uppercase tracking-wide text-muted">Destination</dt><dd>{t.country?.name ?? "—"} {t.cities.length > 0 && `· ${t.cities.join(", ")}`}</dd></div><div><dt className="text-xs uppercase tracking-wide text-muted">Dates</dt><dd>{fmtDate(t.startDate)} → {fmtDate(t.endDate)} ({t.dayCount} days)</dd></div><div><dt className="text-xs uppercase tracking-wide text-muted">Budget</dt><dd>{t.budget ? `${t.budget.toLocaleString()} ${t.currency}` : "—"}</dd></div><div><dt className="text-xs uppercase tracking-wide text-muted">Notes</dt><dd className="whitespace-pre-wrap">{t.notes ?? "—"}</dd></div></dl></section>
            <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Getting around</h2><p className="mt-3 whitespace-pre-wrap text-sm">{t.transportNotes ?? "No transport notes yet."}</p>
              <div className="mt-5 space-y-2">{t.flights.map((f: any) => <div key={f.id} className="flex items-center gap-2 text-sm"><Plane className="size-4 text-muted" />{f.origin} → {f.destination} {f.number}</div>)}{t.accommodations.map((a: any) => <div key={a.id} className="flex items-center gap-2 text-sm"><Hotel className="size-4 text-muted" />{a.name}</div>)}{t.transports.map((a: any) => <div key={a.id} className="flex items-center gap-2 text-sm"><Train className="size-4 text-muted" />{a.type} {a.origin} → {a.destination}</div>)}</div>
              <Notice tone="info" className="mt-5"><Wallet className="mr-1.5 inline size-4" />Add flights, stays and bookings under <b>Preparation</b>.</Notice></section>
          </div>
        )}
      </div>
      <TripDialog open={edit} onClose={() => setEdit(false)} trip={t} />
      {node}
    </div>
  );
}
