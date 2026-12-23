"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MlMap, StyleSpecification } from "maplibre-gl";
import { cn } from "@/lib/client/api";

/**
 * A small map in the style of Google Maps: OpenFreeMap vector tiles (OpenMapTiles schema, "Liberty" style)
 * recoloured to Google's palette, red numbered pins for the day's places in order, a blue pin for the
 * hotel, small orange pins for food, and a dashed line showing the order of visits.
 */
export type MapPin = { lat: number; lng: number; /** rank: a numbered ring (Discover), filled once kept */ kind: "place" | "hotel" | "food" | "rank"; on?: boolean; id?: string; label: string; sub?: string; n?: number; approx?: boolean; /** probably the wrong place: amber */ warn?: boolean };

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE || "https://tiles.openfreemap.org/styles/liberty";
const WORKER_URL = "/vendor/maplibre-gl-worker.mjs";

/* Google Maps' light palette */
const G = {
  land: "#f5f3f0", water: "#9fcbf5", park: "#c9e7c4", wood: "#cfe8c9", building: "#e9e6e1", buildingLine: "#dcd8d1",
  highway: "#fbd774", highwayCase: "#e9b74a", major: "#ffffff", majorCase: "#d6d2ca", minor: "#ffffff", minorCase: "#e2ded7",
  label: "#5b5f66", water_label: "#4a7fb8", poi: "#7a7f87",
};

/** Recolour the Liberty style toward Google Maps (best effort: unknown layers are left as they are). */
function googleify(style: StyleSpecification): StyleSpecification {
  const s = structuredClone(style);
  for (const l of s.layers) {
    const id = l.id.toLowerCase();
    const p = ((l as { paint?: Record<string, unknown> }).paint ??= {});
    const set = (k: string, v: unknown) => { p[k] = v; };
    if (l.type === "background") set("background-color", G.land);
    else if (l.type === "fill") {
      if (/water|ocean|lake|river/.test(id)) set("fill-color", G.water);
      else if (/park|garden|grass|meadow|pitch|golf|cemetery|recreation/.test(id)) set("fill-color", G.park);
      else if (/wood|forest|landcover/.test(id)) { set("fill-color", G.wood); set("fill-opacity", 0.7); }
      else if (/building/.test(id)) { set("fill-color", G.building); set("fill-outline-color", G.buildingLine); }
      else if (/landuse|residential|commercial|industrial|retail/.test(id)) set("fill-color", G.land);
    } else if (l.type === "fill-extrusion") {
      set("fill-extrusion-color", G.building); set("fill-extrusion-opacity", 0.5);
    } else if (l.type === "line") {
      const casing = /casing|outline/.test(id);
      if (/waterway|river|stream|canal/.test(id)) set("line-color", G.water);
      else if (/motorway/.test(id)) set("line-color", casing ? G.highwayCase : G.highway);
      else if (/trunk|primary|major/.test(id)) set("line-color", casing ? G.majorCase : G.major);
      else if (/secondary|tertiary|minor|street|service|road/.test(id) && !/rail|transit|path|track/.test(id)) set("line-color", casing ? G.minorCase : G.minor);
    } else if (l.type === "symbol") {
      if (/water/.test(id)) set("text-color", G.water_label);
      else if (/poi/.test(id)) set("text-color", G.poi);
      else if ((l as { layout?: Record<string, unknown> }).layout?.["text-field"]) set("text-color", G.label);
      if ((l as { layout?: Record<string, unknown> }).layout?.["text-field"]) { set("text-halo-color", "#ffffff"); set("text-halo-width", 1.4); }
    }
  }
  return s;
}

let styleCache: Promise<StyleSpecification> | null = null;
const loadStyle = () => (styleCache ??= fetch(STYLE_URL).then((r) => { if (!r.ok) throw new Error(`map style ${r.status}`); return r.json(); }).then(googleify).catch((e) => { styleCache = null; throw e; }));

/** Google-style pin as an HTML element. */
function pinEl(p: MapPin): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", p.label);
  if (p.kind === "food") {
    el.style.cssText = "width:22px;height:22px;border-radius:50%;background:#f29900;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.35);display:grid;place-items:center;cursor:pointer";
    el.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`;
    return el;
  }
  if (p.kind === "rank") {
    el.style.cssText = `width:30px;height:30px;box-sizing:border-box;border-radius:50%;cursor:pointer;display:grid;place-items:center;border:3px solid ${p.on ? "#fff" : "#17203b"};background:${p.on ? "#2b44a8" : "#fff"};color:${p.on ? "#fff" : "#17203b"};box-shadow:0 1px 4px rgba(23,32,59,.45);font:700 16px/1 "Barlow Condensed",Barlow,sans-serif`;
    el.textContent = p.n != null ? String(p.n) : "";
    return el;
  }
  const color = p.kind === "hotel" ? "#1a73e8" : p.warn ? "#f9ab00" : "#ea4335";
  const dark = p.kind === "hotel" ? "#1557b0" : p.warn ? "#c77c02" : "#b31412";
  const inner = p.kind === "hotel"
    ? `<path d="M9 17.5v-5h8v5M9 15h8M9 12.5h1.5" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
    : p.n != null ? `<text x="13" y="17" text-anchor="middle" font-family="Roboto,Arial,sans-serif" font-size="${p.n > 9 ? 10 : 12}" font-weight="700" fill="#fff">${p.n}</text>`
      : `<circle cx="13" cy="13" r="4.5" fill="${dark}"/>`;
  el.style.cssText = `width:26px;height:38px;cursor:pointer;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.35));${p.approx ? "opacity:.75" : ""}`;
  el.innerHTML = `<svg width="26" height="38" viewBox="0 0 26 38"><path d="M13 1C6.4 1 1 6.3 1 12.9c0 8.9 12 23.6 12 23.6s12-14.7 12-23.6C25 6.3 19.6 1 13 1Z" fill="${color}" stroke="${dark}" stroke-width="1"/>${inner}</svg>`;
  return el;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function MiniMap({ pins, className, interactive = true, route = true, onReady, onPick }: {
  pins: MapPin[]; className?: string; interactive?: boolean; route?: boolean; onReady?: () => void; onPick?: (id: string) => void;
}) {
  const pick = useRef(onPick); pick.current = onPick;
  /** the positions the map was last framed on: keeping a place must not move the map under you */
  const framed = useRef("");
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sig = useMemo(() => JSON.stringify(pins.map((p) => [p.lat.toFixed(5), p.lng.toFixed(5), p.kind, p.n, p.label, p.sub, p.warn, p.on])), [pins]);

  useEffect(() => {
    if (!box.current || !pins.length) return;
    let cancelled = false;
    const markers: { remove: () => void }[] = [];
    (async () => {
      try {
        const [ml, style] = await Promise.all([import("maplibre-gl"), loadStyle()]);
        if (cancelled || !box.current) return;
        ml.setWorkerUrl(WORKER_URL);
        const m = map.current ?? new ml.Map({
          container: box.current, style, attributionControl: { compact: true }, interactive,
          cooperativeGestures: interactive, center: [pins[0].lng, pins[0].lat], zoom: 13, maxZoom: 18, fadeDuration: 0,
        });
        if (!map.current) {
          map.current = m;
          if (interactive) m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
          // if the recoloured style is ever rejected, fall back to OpenFreeMap's own style
          let fellBack = false;
          m.on("error", (ev) => {
            const msg = (ev as unknown as { error?: { message?: string } }).error?.message ?? "";
            if (!m.isStyleLoaded() && !fellBack) { fellBack = true; m.setStyle(STYLE_URL); }
            else if (msg && !/tile|abort|404/i.test(msg)) setErr(msg);
          });
          // the box can be laid out after the map is made (dynamic import, tabs): keep the canvas in step
          const ro = new ResizeObserver(() => m.resize());
          ro.observe(box.current);
          m.once("remove", () => ro.disconnect());
        }

        // order of visits: dashed blue line through the numbered places
        const line = pins.filter((p) => p.kind === "place" && p.n != null).sort((a, b) => a.n! - b.n!).map((p) => [p.lng, p.lat]);
        const drawRoute = () => {
          const data = { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: line } };
          const src = m.getSource("route") as { setData?: (d: unknown) => void } | undefined;
          if (src?.setData) src.setData(data);
          else if (route && line.length > 1) {
            m.addSource("route", { type: "geojson", data });
            m.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.9 } });
            m.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1a73e8", "line-width": 3.5, "line-dasharray": [1.2, 1.6] } });
          }
        };
        if (m.isStyleLoaded()) drawRoute(); else m.once("load", drawRoute);

        // pins: food under places
        for (const p of [...pins].sort((a, b) => (a.kind === "food" ? 0 : 1) - (b.kind === "food" ? 0 : 1))) {
          const popup = new ml.Popup({ offset: p.kind === "food" ? 12 : p.kind === "rank" ? 18 : [0, -34], closeButton: false, maxWidth: "240px" })
            .setHTML(`<div style="font:600 13px/1.3 system-ui,sans-serif">${esc(p.label)}</div>${p.sub ? `<div style="font:12px/1.35 system-ui,sans-serif;color:#5f6368;margin-top:2px">${esc(p.sub)}</div>` : ""}${p.warn ? `<div style="font:600 11px system-ui,sans-serif;color:#c77c02;margin-top:2px">Far from this day's other places: check it</div>` : p.approx ? `<div style="font:11px system-ui,sans-serif;color:#9aa0a6;margin-top:2px">Approximate position</div>` : ""}`);
          const el = pinEl(p);
          if (p.id) el.addEventListener("click", () => pick.current?.(p.id!));
          markers.push(new ml.Marker({ element: el, anchor: p.kind === "food" || p.kind === "rank" ? "center" : "bottom" }).setLngLat([p.lng, p.lat]).setPopup(popup).addTo(m));
        }

        // frame everything (once per set of positions)
        const spots = pins.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).sort().join(";");
        const already = framed.current === spots;
        framed.current = spots;
        if (already) { /* leave the view where you put it */ }
        else if (pins.length === 1) m.jumpTo({ center: [pins[0].lng, pins[0].lat], zoom: 14 });
        else {
          const b = new ml.LngLatBounds();
          for (const p of pins) b.extend([p.lng, p.lat]);
          m.fitBounds(b, { padding: { top: 46, bottom: 24, left: 30, right: 30 }, maxZoom: 15, animate: false });
        }
        setErr(null);
        onReady?.();
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Map unavailable");
      }
    })();
    return () => { cancelled = true; for (const mk of markers) mk.remove(); };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  if (!pins.length) return null;
  return (
    <div className={cn("relative overflow-hidden rounded-xl border border-line bg-[#f5f3f0]", className)}>
      {/* inline size: maplibre's CSS gives .maplibregl-map position:relative, which would beat a class and collapse the map */}
      <div ref={box} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, width: "100%", height: "100%" }} />
      {err && <div className="absolute inset-0 grid place-items-center p-4 text-center text-xs text-muted">Map couldn&apos;t load ({err}).</div>}
    </div>
  );
}
