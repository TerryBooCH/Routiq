"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, Loader2, MapPin, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtRange } from "@/lib/itinerary";

type PlanSummary = { id: string; title: string; startDate: string | null; dayCount: number; cities: string[]; updatedAt: string };

const input = "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";

export function PlanList({ plans }: { plans: PlanSummary[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(plans.length === 0);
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
        },
      });
      router.push(`/plans/${id}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create itinerary"); setBusy(false); }
  }

  async function remove(p: PlanSummary) {
    if (!confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    try { await api(`/api/plans/${p.id}`, { method: "DELETE" }); router.refresh(); }
    catch (err) { alert(err instanceof Error ? err.message : "Could not delete"); }
  }

  return (
    <div className="page-enter space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">My itineraries</h1>
          <p className="mt-1 text-sm text-muted">Day by day: where you sleep on the left, hour-by-hour plan on the right.</p>
        </div>
        {!creating && (
          <button onClick={() => setCreating(true)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accentink shadow-sm hover:brightness-110">
            <Plus className="size-4" />New itinerary
          </button>
        )}
      </div>

      {creating && (
        <form onSubmit={create} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h2 className="text-lg">New itinerary</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1.5 lg:col-span-2"><span className="text-xs font-medium uppercase tracking-wide text-muted">Trip name</span><input className={input} name="title" required placeholder="Japan, Dec 2026" autoFocus /></label>
            <label className="block space-y-1.5"><span className="text-xs font-medium uppercase tracking-wide text-muted">First day</span><input className={input} name="startDate" type="date" /></label>
            <label className="block space-y-1.5"><span className="text-xs font-medium uppercase tracking-wide text-muted">Number of days</span><input className={input} name="dayCount" type="number" min={1} max={120} defaultValue={5} required /></label>
            <label className="block space-y-1.5 lg:col-span-2"><span className="text-xs font-medium uppercase tracking-wide text-muted">Starting city (optional)</span><input className={input} name="city" placeholder="Tokyo" /></label>
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
          <div className="mt-5 flex gap-2">
            <button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accentink hover:brightness-110 disabled:opacity-60">
              {busy && <Loader2 className="size-4 animate-spin" />}Create
            </button>
            {plans.length > 0 && <button type="button" onClick={() => setCreating(false)} className="h-10 rounded-xl px-4 text-sm hover:bg-surface2">Cancel</button>}
          </div>
        </form>
      )}

      {plans.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <li key={p.id} className="group relative rounded-2xl border border-line bg-surface shadow-card transition hover:border-accent/50">
              <Link href={`/plans/${p.id}`} className="block p-5">
                <h3 className="pr-8 text-lg">{p.title}</h3>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
                  <CalendarDays className="size-4" />{fmtRange(p.startDate, p.dayCount) || "No dates yet"} · {p.dayCount} day{p.dayCount === 1 ? "" : "s"}
                </p>
                {p.cities.length > 0 && (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><MapPin className="size-4 shrink-0" /><span className="truncate">{p.cities.join(" → ")}</span></p>
                )}
              </Link>
              <button onClick={() => remove(p)} aria-label={`Delete ${p.title}`} className="absolute right-3 top-3 grid size-8 place-items-center rounded-lg text-muted transition hover:bg-bad/10 hover:text-bad sm:opacity-0 sm:focus:opacity-100 sm:group-hover:opacity-100">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
