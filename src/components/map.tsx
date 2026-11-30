"use client";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { useQuery } from "@tanstack/react-query";
import { MapPinOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, cn } from "@/lib/client/api";

export type MapMarker = { id: string; lat: number; lng: number; color?: string; label?: string; title?: string; origin?: boolean };
export type MapPath = { points: { lat: number; lng: number }[]; color?: string; dashed?: boolean };
type Props = {
  markers: MapMarker[]; selectedId?: string | null; onSelect?: (id: string) => void; paths?: MapPath[];
  center?: { lat: number; lng: number }; zoom?: number; fit?: boolean; cluster?: boolean; className?: string; radiusM?: number;
  onViewport?: (c: { lat: number; lng: number }) => void;
};

export function useConfig() {
  return useQuery({ queryKey: ["config"], queryFn: () => api<{ geoEnabled: boolean; ai: { configured: boolean; provider: string | null } }>("/api/config"), staleTime: 5 * 60_000 });
}

/**
 * Interactive map: Leaflet + OpenStreetMap tiles (free, no API key). When online lookups are switched off, or the tiles
 * can't load, it falls back to a schematic marker view so every marker/selection feature keeps working.
 */
export function MapView(props: Props) {
  const cfg = useConfig();
  const [failed, setFailed] = useState<string | null>(null);
  if (cfg.isLoading) return <div className={cn("skeleton min-h-64", props.className)} />;
  if (cfg.data && !cfg.data.geoEnabled) return <FallbackMap {...props} reason="Online map tiles are switched off on this server — showing a schematic view of your places." />;
  if (failed) return <FallbackMap {...props} reason={failed} />;
  return <LeafletMap {...props} onFail={setFailed} />;
}

function pinHtml(color: string, label?: string, selected?: boolean, origin?: boolean) {
  const size = selected ? 38 : 30;
  return `<div class="routiq-pin${selected ? " is-selected" : ""}${origin ? " is-origin" : ""}" style="--pin:${color};width:${size}px;height:${size}px"><span>${label ?? ""}</span></div>`;
}

function LeafletMap({ markers, selectedId, onSelect, paths, center, zoom, fit = true, cluster = true, className, radiusM, onViewport, onFail }: Props & { onFail: (m: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  const map = useRef<import("leaflet").Map | null>(null);
  const layers = useRef<{ markers: Map<string, import("leaflet").Marker>; group?: import("leaflet").LayerGroup; lines: import("leaflet").Polyline[]; circle?: import("leaflet").Circle }>({ markers: new Map(), lines: [] });
  const [ready, setReady] = useState(false);
  const cb = useRef({ onSelect, onViewport }); cb.current = { onSelect, onViewport };

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const leaflet = (await import("leaflet")).default;
        await import("leaflet.markercluster");
        if (dead || !el.current) return;
        L.current = leaflet;
        const m = leaflet.map(el.current, { center: center ? [center.lat, center.lng] : [20, 0], zoom: zoom ?? 3, zoomControl: true, attributionControl: true });
        const tiles = leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' });
        let errors = 0; let loaded = 0;
        tiles.on("tileload", () => { loaded++; });
        tiles.on("tileerror", () => { errors++; if (errors >= 6 && loaded === 0) onFail("Map tiles couldn't be loaded (offline or blocked) — showing a schematic view instead."); });
        tiles.addTo(m);
        m.on("moveend", () => { const c = m.getCenter(); cb.current.onViewport?.({ lat: c.lat, lng: c.lng }); });
        map.current = m; setReady(true);
        setTimeout(() => m.invalidateSize(), 50);
      } catch (e) { onFail(`The map couldn't start (${e instanceof Error ? e.message : "error"}) — showing a schematic view instead.`); }
    })();
    return () => { dead = true; map.current?.remove(); map.current = null; layers.current = { markers: new Map(), lines: [] }; setReady(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !L.current) return;
    const lf = L.current; const m = map.current; const o = layers.current;
    o.group?.remove(); o.markers.clear();
    const group: import("leaflet").LayerGroup = cluster && markers.length > 25 ? (lf as any).markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50 }) : lf.layerGroup();
    for (const k of markers) {
      const mk = lf.marker([k.lat, k.lng], { title: k.title, keyboard: true, icon: lf.divIcon({ className: "", html: pinHtml(k.color ?? "#e8590c", k.label, k.id === selectedId, k.origin), iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: k.origin ? 500 : 0 });
      mk.on("click", () => cb.current.onSelect?.(k.id));
      if (k.title) mk.bindTooltip(k.title, { direction: "top", offset: [0, -12] });
      o.markers.set(k.id, mk); group.addLayer(mk);
    }
    group.addTo(m); o.group = group;
    if (fit && markers.length) {
      if (markers.length === 1) m.setView([markers[0].lat, markers[0].lng], zoom ?? 14);
      else m.fitBounds(lf.latLngBounds(markers.map((k) => [k.lat, k.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
    } else if (center) m.setView([center.lat, center.lng], zoom ?? m.getZoom());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, markers, cluster, fit, center?.lat, center?.lng, zoom]);

  useEffect(() => {
    if (!ready || !L.current) return;
    const lf = L.current;
    for (const k of markers) layers.current.markers.get(k.id)?.setIcon(lf.divIcon({ className: "", html: pinHtml(k.color ?? "#e8590c", k.label, k.id === selectedId, k.origin), iconSize: [30, 30], iconAnchor: [15, 15] }));
    const sel = markers.find((k) => k.id === selectedId); if (sel) map.current?.panTo([sel.lat, sel.lng]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, ready]);

  useEffect(() => {
    if (!ready || !map.current || !L.current) return;
    const lf = L.current; const o = layers.current;
    o.lines.forEach((l) => l.remove()); o.lines = [];
    for (const p of paths ?? []) if (p.points.length > 1) o.lines.push(lf.polyline(p.points.map((q) => [q.lat, q.lng] as [number, number]), { color: p.color ?? "#e8590c", weight: 4, opacity: 0.85, dashArray: p.dashed ? "8 8" : undefined }).addTo(map.current));
  }, [ready, paths]);

  useEffect(() => {
    if (!ready || !map.current || !L.current) return;
    layers.current.circle?.remove();
    if (radiusM && center) layers.current.circle = L.current.circle([center.lat, center.lng], { radius: radiusM, color: "#e8590c", weight: 1.5, opacity: 0.5, fillOpacity: 0.05, interactive: false }).addTo(map.current);
  }, [ready, radiusM, center?.lat, center?.lng]);

  return <div ref={el} className={cn("routiq-map min-h-64 bg-surface2", className)} role="application" aria-label="Interactive map" />;
}

/** Functional offline/unavailable map: equirectangular scatter of the same markers (selectable, same callbacks). */
function FallbackMap({ markers, selectedId, onSelect, paths, center, className, reason }: Props & { reason: string }) {
  const pts = useMemo(() => [...markers, ...(center && !markers.length ? [{ id: "_c", ...center }] : [])], [markers, center]);
  const box = useMemo(() => {
    const all = [...pts, ...(paths ?? []).flatMap((p) => p.points)];
    if (!all.length) return { minLat: -60, maxLat: 70, minLng: -180, maxLng: 180 };
    const minLat = Math.min(...all.map((p) => p.lat)), maxLat = Math.max(...all.map((p) => p.lat)), minLng = Math.min(...all.map((p) => p.lng)), maxLng = Math.max(...all.map((p) => p.lng));
    const padLat = Math.max((maxLat - minLat) * 0.15, 0.01), padLng = Math.max((maxLng - minLng) * 0.15, 0.01);
    return { minLat: minLat - padLat, maxLat: maxLat + padLat, minLng: minLng - padLng, maxLng: maxLng + padLng };
  }, [pts, paths]);
  const W = 1000, H = 600;
  const x = (lng: number) => ((lng - box.minLng) / (box.maxLng - box.minLng)) * W;
  const y = (lat: number) => H - ((lat - box.minLat) / (box.maxLat - box.minLat)) * H;
  return (
    <div className={cn("relative min-h-64 overflow-hidden bg-surface2", className)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" role="img" aria-label="Schematic map of locations">
        <defs><pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="var(--line)" strokeWidth="1" /></pattern></defs>
        <rect width={W} height={H} fill="url(#grid)" />
        {(paths ?? []).map((p, i) => <polyline key={i} points={p.points.map((q) => `${x(q.lng)},${y(q.lat)}`).join(" ")} fill="none" stroke={p.color ?? "var(--accent)"} strokeWidth="4" strokeDasharray={p.dashed ? "8 8" : undefined} strokeLinecap="round" strokeLinejoin="round" />)}
        {markers.map((m) => (
          <g key={m.id} transform={`translate(${x(m.lng)},${y(m.lat)})`} onClick={() => onSelect?.(m.id)} className="cursor-pointer" tabIndex={0} role="button" aria-label={m.title ?? m.id} onKeyDown={(e) => e.key === "Enter" && onSelect?.(m.id)}>
            <circle r={m.id === selectedId ? 15 : 11} fill={m.origin ? "var(--navy)" : m.color ?? "var(--accent)"} stroke="#fff" strokeWidth="3" />
            {m.label && <text textAnchor="middle" y="4" fontSize="12" fontWeight="700" fill="#fff">{m.label}</text>}
            <title>{m.title}</title>
          </g>
        ))}
      </svg>
      <div className="absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs text-muted shadow-card"><MapPinOff className="mt-0.5 size-3.5 shrink-0" /><span>{reason}</span></div>
    </div>
  );
}
