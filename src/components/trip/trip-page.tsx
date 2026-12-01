"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Camera, PencilLine, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, ErrorNote, Skeleton, Tabs, useConfirm, useToast } from "@/components/ui";
import { api, fmtDate, flag } from "@/lib/client/api";
import { Itinerary } from "./itinerary";
import { Expenses, Prep } from "./trip-tabs";
import { TripDialog } from "./trips-page";

export function TripPage({ id }: { id: string }) {
  const router = useRouter(); const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const [tab, setTab] = useState<"itinerary" | "expenses" | "prep">("itinerary"); const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ["trip", id], queryFn: () => api<any>(`/api/trips/${id}`) });
  const cover = useRef<HTMLInputElement>(null);
  if (q.isLoading) return <div className="mx-auto max-w-[1200px] space-y-4 p-8"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  if (!q.data) return <div className="mx-auto max-w-xl p-8"><ErrorNote error={q.error} /><Link href="/trips" className="mt-4 inline-block text-accent underline">Back to trips</Link></div>;
  const t = q.data;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-4 md:px-8 md:py-6">
      <Link href="/trips" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />My Trips</Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl leading-tight md:text-4xl">{flag(t.country?.code)} {t.name}</h1>
          <p className="mt-1 text-sm text-muted">{fmtDate(t.startDate, { day: "numeric", month: "short" })} – {fmtDate(t.endDate)} · {t.dayCount} days{t.cities.length > 0 && ` · ${t.cities.join(" · ")}`}{t.isDemo && " · sample data"}
            {(t.totals.critical > 0 || t.totals.warnings > 0) && <span className="ml-2 text-warn">{t.totals.critical + t.totals.warnings} schedule issue{t.totals.critical + t.totals.warnings > 1 ? "s" : ""}</span>}</p>
        </div>
        <div className="flex gap-1.5"><input ref={cover} type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append("file", f); fd.append("attach", `trip:${id}`); try { await api("/api/uploads", { body: fd }); qc.invalidateQueries({ queryKey: ["trip", id] }); } catch (er) { toast((er as Error).message, "err"); } }} />
          <Button size="icon" variant="ghost" aria-label="Set cover image" onClick={() => cover.current?.click()}><Camera className="size-4" /></Button>
          <Button onClick={() => setEdit(true)}><PencilLine className="size-4" />Edit</Button>
          <Button size="icon" variant="ghost" aria-label="Archive trip" onClick={async () => { await api(`/api/trips/${id}`, { method: "PATCH", body: { status: t.storedStatus === "ARCHIVED" ? "PLANNING" : "ARCHIVED" } }); qc.invalidateQueries({ queryKey: ["trips"] }); router.push("/trips"); }}><Archive className="size-4" /></Button>
          <Button variant="danger" size="icon" aria-label="Delete trip" onClick={async () => { if (await confirm(`Delete “${t.name}”?`, { body: "Days, stops, bookings and checklists are deleted. Logged expenses are kept but unlinked from the trip." })) { await api(`/api/trips/${id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["trips"] }); router.replace("/trips"); } }}><Trash2 className="size-4" /></Button></div>
      </header>
      <div className="mt-5"><Tabs value={tab} onChange={setTab} tabs={[{ id: "itinerary", label: "Itinerary" }, { id: "prep", label: "Bookings & checklists" }, { id: "expenses", label: "Expenses" }]} /></div>
      <div className="mt-5">
        {tab === "itinerary" && <Itinerary trip={t} />}
        {tab === "prep" && <Prep trip={t} />}
        {tab === "expenses" && <Expenses trip={t} />}
      </div>
      <TripDialog open={edit} onClose={() => setEdit(false)} trip={t} />
      {node}
    </div>
  );
}
