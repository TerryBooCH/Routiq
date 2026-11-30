"use client";
import { Crosshair, Home, Loader2, MapPin, Search } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Chip, Dialog, Field, Input, Notice } from "@/components/ui";
import { useLocation } from "@/components/providers";
import { api } from "@/lib/client/api";
import { parseCoordinatesClient } from "@/lib/client/coords";

export const RADII = [1, 3, 5, 10, 25, 50];

export function LocationButton({ className }: { className?: string }) {
  const { loc, radiusKm } = useLocation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={className ?? "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-3.5 text-sm font-medium transition hover:bg-surface2"} aria-label={`Change location, currently ${loc.label}, ${radiusKm} kilometres`}>
        <MapPin className="size-4 text-accent" /><span className="max-w-[180px] truncate">{loc.label}</span><span className="shrink-0 text-muted">· {radiusKm} km</span>
      </button>
      <LocationDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function LocationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { loc, radiusKm, setLoc, setRadiusKm, locate, locating, gpsError } = useLocation();
  const [q, setQ] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [coords, setCoords] = useState(""); const [custom, setCustom] = useState("");
  async function pickCity(label: string) {
    setBusy(true); setErr("");
    try { const g = await api(`/api/google/geocode?q=${encodeURIComponent(label)}`); setLoc({ lat: g.lat, lng: g.lng, label: label.split(",")[0], source: "city" }); onClose(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function useHome() { try { const s = await api("/api/settings"); if (s.home) { setLoc({ ...s.home, label: s.home.label ?? "Home", source: "home" }); onClose(); } else setErr("No home location saved yet. Set one in Settings."); } catch (e) { setErr((e as Error).message); } }
  return (
    <Dialog open={open} onClose={onClose} title="Where are you exploring?">
      <div className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-2">
          <Button onClick={async () => { await locate(); if (!gpsError) onClose(); }} loading={locating}><Crosshair className="size-4" />Use my current location</Button>
          <Button onClick={useHome}><Home className="size-4" />Use home location</Button>
        </div>
        {gpsError && <Notice>{gpsError}</Notice>}
        <Field label="Search a city or country" hint="Press Enter — one Google geocoding lookup (results are remembered).">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 1) pickCity(q.trim()); }}><div className="relative flex-1"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kyoto, Lisbon, Sydney…" aria-label="Search destination" /></div><Button type="submit" loading={busy} disabled={q.trim().length < 2}>Go</Button></form>
        </Field>
        {err && <Notice>{err} <span className="text-muted">You can still enter coordinates below.</span></Notice>}
        <Field label="Or enter coordinates" hint="Latitude, longitude">
          <div className="flex gap-2"><Input value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="35.6762, 139.6503" inputMode="decimal" aria-label="Coordinates" />
            <Button onClick={() => { const c = parseCoordinatesClient(coords); if (!c) { setErr("Enter valid coordinates, e.g. 35.6762, 139.6503"); return; } setLoc({ ...c, label: `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`, source: "coords" }); onClose(); }}>Go</Button></div>
        </Field>
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Search radius</div>
          <div className="flex flex-wrap gap-2">
            {RADII.map((r) => <Chip key={r} active={radiusKm === r} onClick={() => setRadiusKm(r)}>{r} km</Chip>)}
            <div className="flex items-center gap-1.5"><Input className="h-8 w-24" type="number" min={0.1} max={50} step={0.5} placeholder="Custom" value={custom} aria-label="Custom radius in km" onChange={(e) => setCustom(e.target.value)} onBlur={() => { const n = Number(custom); if (n > 0 && n <= 50) setRadiusKm(n); }} /><span className="text-xs text-muted">km</span></div>
          </div>
        </div>
        <div className="text-xs text-muted">Current: <Badge>{loc.label}</Badge> {loc.source === "default" && "(default — choose your own)"}</div>
      </div>
    </Dialog>
  );
}
