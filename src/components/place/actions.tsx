"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Dialog, ErrorNote, Field, Input, Select, Stars, Textarea, useToast } from "@/components/ui";
import { ApiError, api, hm } from "@/lib/client/api";
import { TagInput, type Draft } from "./shared";

export type CardPlace = {
  key: string; name: string; category?: string | null; rating?: number | null; reviewCount?: number | null; priceLevel?: number | null; distanceM?: number | null;
  openNow?: boolean | null; summary?: string | null; photoUrl?: string | null; score?: number; factors?: any[]; lat: number; lng: number; googlePlaceId?: string | null;
  address?: string | null; types?: string[]; saved?: { id: string; statuses: string[]; tags?: string[]; personalRating?: number | null } | null; tags?: string[]; source: "osm" | "saved";
  primaryType?: string | null; notable?: boolean; cuisine?: string | null;
};

/** Saves a card's place (fetching full OpenStreetMap details when it has a place id) and returns the saved place id. Handles duplicates. */
export async function ensureSaved(card: CardPlace, statuses: string[] = ["WANT_TO_VISIT"]): Promise<{ id: string; created: boolean }> {
  if (card.saved?.id) return { id: card.saved.id, created: false };
  let draft: Draft = { name: card.name, lat: card.lat, lng: card.lng, address: card.address, googlePlaceId: card.googlePlaceId, gRating: card.rating, gReviewCount: card.reviewCount, gPriceLevel: card.priceLevel, gTypes: card.types };
  if (card.googlePlaceId) { try { draft = (await api(`/api/geo/details?id=${encodeURIComponent(card.googlePlaceId)}`)).draft; } catch { /* use snapshot */ } }
  try {
    const r = await api("/api/places", { body: { ...draft, statuses } });
    return { id: r.place.id, created: true };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      const same = e.body.duplicates.find((d: any) => d.reasons.includes("Same map place ID")) ?? e.body.duplicates[0];
      if (same) return { id: same.id, created: false };
    }
    throw e;
  }
}

export function usePlaceActions() {
  const qc = useQueryClient(); const toast = useToast();
  const refresh = () => { for (const k of ["places", "discover", "place", "map", "stats"]) qc.invalidateQueries({ queryKey: [k] }); };
  async function toggleStatus(card: CardPlace, status: "WANT_TO_VISIT" | "FAVOURITE" | "REJECTED") {
    try {
      const had = card.saved?.statuses.includes(status);
      if (!card.saved) { await ensureSaved(card, [status]); toast(status === "FAVOURITE" ? "Added to favourites" : "Saved to My Places"); refresh(); return; }
      const next = had ? card.saved.statuses.filter((s) => s !== status) : [...card.saved.statuses, status];
      await api(`/api/places/${card.saved.id}`, { method: "PATCH", body: { statuses: next.length ? next : ["WANT_TO_VISIT"] } });
      toast(had ? "Removed" : status === "FAVOURITE" ? "Added to favourites" : "Updated"); refresh();
    } catch (e) { toast((e as Error).message, "err"); }
  }
  return { toggleStatus, refresh };
}

export function VisitDialog({ open, onClose, card, onDone }: { open: boolean; onClose: () => void; card: CardPlace | null; onDone?: () => void }) {
  const toast = useToast(); const { refresh } = usePlaceActions();
  const [f, setF] = useState({ visitedAt: new Date().toISOString().slice(0, 10), rating: 0, experience: "", companions: "", spend: "", currency: "SGD", highlights: "", remember: "" });
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!card) return; setBusy(true); setError(null);
    try {
      const { id } = await ensureSaved(card, ["VISITED"]);
      await api(`/api/places/${id}/visits`, { body: { visitedAt: f.visitedAt, rating: f.rating || null, experience: f.experience || null, companions: f.companions.split(",").map((s) => s.trim()).filter(Boolean), tags, spend: f.spend ? Number(f.spend) : null, currency: f.spend ? f.currency : null, highlights: f.highlights || null, remember: f.remember || null } });
      toast("Visit recorded"); refresh(); onDone?.(); onClose();
    } catch (err) { setError(err); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Log a visit${card ? ` · ${card.name}` : ""}`} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date"><Input type="date" required value={f.visitedAt} onChange={(e) => setF({ ...f, visitedAt: e.target.value })} /></Field>
          <Field label="Your rating"><div className="flex h-10 items-center"><Stars size={22} value={f.rating} onChange={(n) => setF({ ...f, rating: n })} /></div></Field>
          <Field label="Companions" hint="Comma separated"><Input value={f.companions} onChange={(e) => setF({ ...f, companions: e.target.value })} /></Field>
          <Field label="Spend"><div className="flex gap-2"><Input type="number" min="0" step="0.01" value={f.spend} onChange={(e) => setF({ ...f, spend: e.target.value })} /><Input className="w-24 uppercase" maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></div></Field>
        </div>
        <Field label="Experience"><Textarea value={f.experience} onChange={(e) => setF({ ...f, experience: e.target.value })} placeholder="What was it like?" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Highlights"><Input value={f.highlights} onChange={(e) => setF({ ...f, highlights: e.target.value })} /></Field>
          <Field label="Things to remember"><Input value={f.remember} onChange={(e) => setF({ ...f, remember: e.target.value })} /></Field>
        </div>
        <Field label="Tags"><TagInput value={tags} onChange={setTags} /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save visit</Button></div>
      </form>
    </Dialog>
  );
}

export function AddToTripDialog({ open, onClose, card }: { open: boolean; onClose: () => void; card: CardPlace | null }) {
  const toast = useToast(); const qc = useQueryClient(); const { refresh } = usePlaceActions();
  const trips = useQuery({ queryKey: ["trips"], enabled: open, queryFn: () => api<any[]>("/api/trips") });
  const [tripId, setTripId] = useState(""); const [dayId, setDayId] = useState("");
  const usable = (trips.data ?? []).filter((t) => t.status !== "COMPLETED");
  const tid = tripId || usable[0]?.id || "";
  const detail = useQuery({ queryKey: ["trip", tid], enabled: open && !!tid, queryFn: () => api<any>(`/api/trips/${tid}`) });
  const did = dayId && detail.data?.days.some((d: any) => d.id === dayId) ? dayId : (detail.data?.days.find((d: any) => d.stops.length === 0) ?? detail.data?.days[0])?.id ?? "";
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  async function add() {
    if (!card || !did) return; setBusy(true); setError(null);
    try {
      const { id } = await ensureSaved(card, ["PLANNED"]);
      const r = await api(`/api/trips/${tid}/days/${did}/stops`, { body: { placeId: id, travelMode: "WALK" } });
      const crit = r.day.counts.critical, warn = r.day.counts.warning;
      toast(crit || warn ? `Added — ${crit ? crit + " conflict(s)" : ""}${crit && warn ? ", " : ""}${warn ? warn + " warning(s)" : ""} on that day` : "Added to itinerary", crit ? "err" : "ok");
      refresh(); qc.invalidateQueries({ queryKey: ["trip"] }); qc.invalidateQueries({ queryKey: ["trips"] }); onClose();
    } catch (e) { setError(e); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Add to itinerary${card ? ` · ${card.name}` : ""}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!did} onClick={add}>Add stop</Button></>}>
      {!usable.length && !trips.isLoading ? <p className="text-sm text-muted">You have no active trips yet. Create one from <a className="text-accent underline" href="/trips">My Trips</a> first.</p> : (
        <div className="space-y-4">
          <Field label="Trip"><Select value={tid} onChange={(e) => { setTripId(e.target.value); setDayId(""); }}>{usable.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.startDate}</option>)}</Select></Field>
          <Field label="Day"><Select value={did} onChange={(e) => setDayId(e.target.value)}>{detail.data?.days.map((d: any) => <option key={d.id} value={d.id}>Day {d.dayNo} · {d.date} · {d.stops.length} stop{d.stops.length === 1 ? "" : "s"}{d.stops.length ? ` (ends ${hm(d.summary.endMin)})` : ""}</option>)}</Select></Field>
          <ErrorNote error={error} />
        </div>
      )}
    </Dialog>
  );
}
