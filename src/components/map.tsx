"use client";
import { MarkerClusterer } from "@googlemaps/markerclusterer";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { useQuery } from "@tanstack/react-query";
import { MapPinOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "./providers";
import { ApiError, api, cn } from "@/lib/client/api";

export type MapMarker = { id: string; lat: number; lng: number; color?: string; label?: string; title?: string; origin?: boolean };
export type MapPath = { points: { lat: number; lng: number }[]; color?: string; dashed?: boolean };
type Props = {
  markers: MapMarker[]; selectedId?: string | null; onSelect?: (id: string) => void; paths?: MapPath[];
  center?: { lat: number; lng: number }; zoom?: number; fit?: boolean; cluster?: boolean; className?: string; radiusM?: number;
  onViewport?: (c: { lat: number; lng: number }) => void;
};

let configured = false;
function useMapsConfig() {
  return useQuery({ queryKey: ["config"], queryFn: () => api<{ mapsKey: string | null; mapId: string | null; googleServerConfigured: boolean; ai: { configured: boolean; provider: string | null } }>("/api/config"), staleTime: 5 * 60_000 });
}
export const useConfig = useMapsConfig;

const DARK_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#1a2733" }] }, { elementType: "labels.text.fill", stylers: [{ color: "#93a0ac" }] }, { elementType: "labels.text.stroke", stylers: [{ color: "#121c25" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0b131a" }] }, { featureType: "road", elementType: "geometry", stylers: [{ color: "#26384a" }] }, { featureType: "poi", stylers: [{ visibility: "off" }] },
];

function pin(color: string, label?: string, selected?: boolean) {
  const s = selected ? 40 : 32;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s * 1.25}" viewBox="0 0 32 40"><path d="M16 1C8 1 2 7 2 15c0 10 14 24 14 24s14-14 14-24C30 7 24 1 16 1z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="16" cy="15" r="${label ? 8.5 : 5}" fill="#fff"/>${label ? `<text x="16" y="19" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="${color}">${label}</text>` : ""}</svg>`;
  return { url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg), scaledSize: new google.maps.Size(s, s * 1.25), anchor: new google.maps.Point(s / 2, s * 1.25) };
}

export function MapView(props: Props) {
  const cfg = useMapsConfig();
  const [failed, setFailed] = useState<string | null>(null);
  if (cfg.isLoading) return <div className={cn("skeleton min-h-64", props.className)} />;
  if (!cfg.data?.mapsKey || failed) return <FallbackMap {...props} reason={failed ?? "Google Maps is not configured — set GOOGLE_MAPS_BROWSER_KEY to enable the interactive map."} />;
  return <GMap {...props} apiKey={cfg.data.mapsKey} mapId={cfg.data.mapId} onFail={setFailed} />;
}

function GMap({ markers, selectedId, onSelect, paths, center, zoom, fit = true, cluster = true, className, radiusM, onViewport, apiKey, mapId, onFail }: Props & { apiKey: string; mapId: string | null; onFail: (m: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const objs = useRef<{ markers: Map<string, google.maps.Marker>; clusterer?: MarkerClusterer; lines: google.maps.Polyline[]; circle?: google.maps.Circle }>({ markers: new Map(), lines: [] });
  const [ready, setReady] = useState(false);
  const { theme } = useTheme();
  const cb = useRef({ onSelect, onViewport }); cb.current = { onSelect, onViewport };

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        await api("/api/google/maps-load", { method: "POST", body: {} }); // counts the load; refused when the budget is used up
        if (!configured) { setOptions({ key: apiKey, v: "weekly" }); configured = true; }
        const { Map: GoogleMap } = (await importLibrary("maps")) as google.maps.MapsLibrary;
        if (dead || !el.current) return;
        map.current = new GoogleMap(el.current, { center: center ?? { lat: 20, lng: 0 }, zoom: zoom ?? 3, disableDefaultUI: true, zoomControl: true, gestureHandling: "greedy", clickableIcons: false, ...(mapId ? { mapId } : {}) });
        map.current.addListener("idle", () => { const c = map.current!.getCenter(); if (c) cb.current.onViewport?.({ lat: c.lat(), lng: c.lng() }); });
        setReady(true);
      } catch (e) { onFail(e instanceof ApiError ? e.message : `Google Maps failed to load (${e instanceof Error ? e.message : "error"}). Check the browser key and its referrer restrictions.`); }
    })();
    (window as any).gm_authFailure = () => onFail("Google Maps rejected the browser API key. Check key restrictions and that Maps JavaScript API is enabled.");
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  useEffect(() => { if (ready && !mapId) map.current?.setOptions({ styles: theme === "dark" ? DARK_STYLE : [] }); }, [theme, ready, mapId]);

  // markers
  useEffect(() => {
    if (!ready || !map.current) return;
    const o = objs.current; const m = map.current;
    o.clusterer?.clearMarkers(); o.markers.forEach((mk) => mk.setMap(null)); o.markers.clear();
    for (const k of markers) {
      const mk = new google.maps.Marker({ position: k, title: k.title, icon: pin(k.origin ? "#0e1e2c" : k.color ?? "#d4502a", k.label, k.id === selectedId), zIndex: k.id === selectedId ? 999 : undefined, optimized: true });
      mk.addListener("click", () => cb.current.onSelect?.(k.id));
      o.markers.set(k.id, mk);
    }
    if (cluster && markers.length > 25) {
      o.clusterer = new MarkerClusterer({ map: m, markers: [...o.markers.values()] });
    } else { o.markers.forEach((mk) => mk.setMap(m)); }
    if (fit && markers.length) {
      const b = new google.maps.LatLngBounds(); markers.forEach((k) => b.extend(k));
      if (markers.length === 1) { m.setCenter(markers[0]); m.setZoom(zoom ?? 14); } else m.fitBounds(b, 48);
    } else if (center) { m.setCenter(center); if (zoom) m.setZoom(zoom); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, markers, cluster, fit]);

  // selection restyle
  useEffect(() => {
    if (!ready) return;
    for (const k of markers) { const mk = objs.current.markers.get(k.id); if (mk) { mk.setIcon(pin(k.origin ? "#0e1e2c" : k.color ?? "#d4502a", k.label, k.id === selectedId)); mk.setZIndex(k.id === selectedId ? 999 : undefined as never); } }
    const sel = markers.find((k) => k.id === selectedId); if (sel) map.current?.panTo(sel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, ready]);

  useEffect(() => {
    if (!ready || !map.current) return;
    objs.current.lines.forEach((l) => l.setMap(null)); objs.current.lines = [];
    for (const p of paths ?? []) {
      if (p.points.length < 2) continue;
      objs.current.lines.push(new google.maps.Polyline({ path: p.points, map: map.current, strokeColor: p.color ?? "#d4502a", strokeOpacity: p.dashed ? 0 : 0.85, strokeWeight: 4, ...(p.dashed ? { icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.8, scale: 3 }, offset: "0", repeat: "14px" }] } : {}) }));
    }
  }, [ready, paths]);

  useEffect(() => {
    if (!ready || !map.current) return;
    objs.current.circle?.setMap(null);
    if (radiusM && center) objs.current.circle = new google.maps.Circle({ map: map.current, center, radius: radiusM, strokeColor: "#d4502a", strokeOpacity: 0.5, strokeWeight: 1.5, fillColor: "#d4502a", fillOpacity: 0.05, clickable: false });
  }, [ready, radiusM, center?.lat, center?.lng]);

  return <div ref={el} className={cn("min-h-64 bg-surface2", className)} role="application" aria-label="Interactive map" />;
}

/** Functional offline/unconfigured map: equirectangular scatter of the same markers (selectable, same callbacks). */
function FallbackMap({ markers, selectedId, onSelect, paths, center, className, reason }: Props & { reason: string }) {
  const pts = useMemo(() => [...markers, ...(center && !markers.length ? [{ id: "_c", ...center }] : [])], [markers, center]);
  const box = useMemo(() => {
    const all = [...pts, ...(paths ?? []).flatMap((p) => p.points)];
    if (!all.length) return { minLat: -60, maxLat: 70, minLng: -180, maxLng: 180 };
    let minLat = Math.min(...all.map((p) => p.lat)), maxLat = Math.max(...all.map((p) => p.lat)), minLng = Math.min(...all.map((p) => p.lng)), maxLng = Math.max(...all.map((p) => p.lng));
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
