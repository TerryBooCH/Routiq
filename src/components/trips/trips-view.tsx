"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ClipboardPaste, Loader2, Plus, Search } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { todayLocal } from "@/lib/itinerary";
import { usePrefs } from "@/components/prefs";
import { Dialog, btnGhost, btnPrimary, btnSecondary, inputCls, labelCls } from "@/components/dialog";
import { sortTrips } from "@/components/shell/app-shell";
import { TripCard, tripPhase, type TripLite } from "./trip-card";
import { ImportDialog } from "./import-dialog";

type Filter = "all" | "upcoming" | "past";

export function TripsView({ trips }: { trips: TripLite[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [today, setToday] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  useEffect(() => setToday(todayLocal()), []);
  useEffect(() => {
    if (params.get("new")) setCreating(true);
    if (params.get("import")) setImporting(true);
  }, [params]);
  const closeDialogs = () => { setCreating(false); setImporting(false); if (params.get("new") || params.get("import")) router.replace("/trips"); };

  const shown = useMemo(() => {
    const s = today ? sortTrips(trips, today) : trips;
    return s.filter((t) => {
      const k = tripPhase(t, today).kind;
      if (filter === "upcoming" && k === "past") return false;
      if (filter === "past" && k !== "past") return false;
      const needle = q.trim().toLowerCase();
      return !needle || t.title.toLowerCase().includes(needle) || t.cities.some((c) => c.toLowerCase().includes(needle));
    });
  }, [trips, today, filter, q]);

  async function remove(t: TripLite) {
    if (!confirm(`Delete "${t.title}"? This can't be undone.`)) return;
    try { await api(`/api/plans/${t.id}`, { method: "DELETE" }); router.refresh(); } catch (e) { alert(e instanceof Error ? e.message : "Could not delete"); }
  }
  async function duplicate(t: TripLite) {
    try { const { id } = await api<{ id: string }>(`/api/plans/${t.id}/duplicate`, { method: "POST" }); router.push(`/trips/${id}`); router.refresh(); }
    catch (e) { alert(e instanceof Error ? e.message : "Could not duplicate"); }
  }

  return (
    <div className="page-enter mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">My trips</h1>
          <p className="mt-1 text-sm text-muted">{trips.length} trip{trips.length === 1 ? "" : "s"}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setImporting(true)} className={btnSecondary}><ClipboardPaste className="size-4" />Bring in a Google Doc</button>
          <button onClick={() => setCreating(true)} className={btnPrimary}><Plus className="size-4" />Plan a new trip</button>
        </div>
      </header>

      {trips.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Filter trips">
            {(["all", "upcoming", "past"] as Filter[]).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
                className={cn("h-9 rounded-lg px-3.5 text-sm font-semibold transition", filter === f ? "bg-accent text-accentink" : "text-muted hover:text-ink")}>{f === "all" ? "All" : f === "upcoming" ? "Coming up" : "Been there"}</button>
            ))}
          </div>
          <label className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by trip or city" aria-label="Search trips" className={cn(inputCls, "h-10 pl-9")} />
          </label>
        </div>
      )}

      {trips.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line bg-surface p-10 text-center">
          <h2 className="text-2xl">No trips yet</h2>
          <p className="mt-2 text-muted">Start a fresh one, or bring in a trip you already planned in Google Docs.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => setImporting(true)} className={btnSecondary}><ClipboardPaste className="size-4" />Import</button>
            <button onClick={() => setCreating(true)} className={btnPrimary}><Plus className="size-4" />New trip</button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-muted">No trips match that search.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
          {shown.map((t) => <TripCard key={t.id} t={t} today={today} onDelete={() => remove(t)} onDuplicate={() => duplicate(t)} />)}
        </div>
      )}

      <NewTripDialog open={creating} onClose={closeDialogs} />
      <ImportDialog open={importing} onClose={closeDialogs} />
    </div>
  );
}

function NewTripDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { prefs } = usePrefs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(null);
    const f = new FormData(e.currentTarget);
    try {
      const { id } = await api<{ id: string }>("/api/plans", {
        body: {
          title: String(f.get("title") || ""),
          startDate: String(f.get("startDate") || "") || null,
          dayCount: Number(f.get("dayCount")) || 1,
          city: String(f.get("city") || ""),
          currency: String(f.get("currency") || ""),
        },
      });
      router.push(`/trips/${id}`); router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create trip"); setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Plan a new trip">
      <form id="new-trip" onSubmit={create} className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1.5 sm:col-span-2"><span className={labelCls}>What should we call it?</span><input className={inputCls} name="title" required placeholder="e.g. Japan in December" autoFocus /></label>
        <label className="block space-y-1.5"><span className={labelCls}>First day</span><input className={inputCls} name="startDate" type="date" /><span className="block text-xs text-muted">You can add this later.</span></label>
        <label className="block space-y-1.5"><span className={labelCls}>How many days?</span><input className={inputCls} name="dayCount" type="number" min={1} max={120} defaultValue={5} required /></label>
        <label className="block space-y-1.5"><span className={labelCls}>First city</span><input className={inputCls} name="city" placeholder="Optional, e.g. Tokyo" /></label>
        <label className="block space-y-1.5"><span className={labelCls}>Money symbol</span><input className={inputCls} name="currency" defaultValue={prefs.currency} maxLength={6} placeholder="¥" /></label>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3.5 py-2.5 text-sm text-bad sm:col-span-2">{error}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button type="submit" disabled={busy} className={btnPrimary}>{busy && <Loader2 className="size-4 animate-spin" />}Start planning</button>
        </div>
      </form>
    </Dialog>
  );
}
