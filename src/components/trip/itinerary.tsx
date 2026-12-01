"use client";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertOctagon, AlertTriangle, Bed, Bike, Bus, Car, ChevronDown, Footprints, GripVertical, Info, MapPin, Minus, MoreHorizontal, Plus, Trash2, Utensils, Wand2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Dialog, Input, Notice, Textarea, useToast } from "@/components/ui";
import { MapView, type MapMarker, type MapPath } from "@/components/map";
import { api, cn, fmtDist, fmtMin, hm } from "@/lib/client/api";
import { decodePolyline } from "@/lib/client/polyline";
import { catColor } from "@/components/place/shared";
import { mapsDirections } from "@/lib/client/links";

const MODES = [
  { id: "WALK", icon: Footprints, label: "Walk" }, { id: "TRANSIT", icon: Bus, label: "Public transport" }, { id: "DRIVE", icon: Car, label: "Drive" }, { id: "BICYCLE", icon: Bike, label: "Cycle" },
] as const;
const SEV_ICON = { critical: AlertOctagon, warning: AlertTriangle, suggestion: Info } as const;
const SEV_CLS = { critical: "text-bad", warning: "text-warn", suggestion: "text-muted" } as const;

/** The whole trip as one table: left = date + city + hotel for the night, right = the hour-by-hour plan with travel time between stops. */
export function Itinerary({ trip }: { trip: any }) {
  const qc = useQueryClient(); const toast = useToast();
  const [addDay, setAddDay] = useState<any>(null); const [opt, setOpt] = useState<{ day: any; proposal: any } | null>(null); const [mapDayId, setMapDayId] = useState<string | null>(null);

  const setDay = (d: any) => qc.setQueryData(["trip", trip.id], (t: any) => t && { ...t, days: t.days.map((x: any) => (x.id === d.id ? d : x)) });
  const refreshAll = () => { qc.invalidateQueries({ queryKey: ["trip", trip.id] }); qc.invalidateQueries({ queryKey: ["trips"] }); qc.invalidateQueries({ queryKey: ["places"] }); };
  // Edits are applied strictly in order: a slower earlier response can never overwrite a newer one.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function mutate<T>(fn: () => Promise<T>, after?: (r: T) => void) {
    const run = queue.current.then(() => mutateNow(fn, after), () => mutateNow(fn, after));
    queue.current = run;
    return run;
  }
  async function mutateNow<T>(fn: () => Promise<T>, after?: (r: T) => void) {
    try { const r = await fn(); after?.(r); if ((r as any)?.routingNotes?.length) toast((r as any).routingNotes[0], "err"); return r; } catch (e) { toast((e as Error).message, "err"); refreshAll(); }
  }
  async function propose(day: any) {
    try { setOpt({ day, proposal: await api(`/api/trips/${trip.id}/days/${day.id}/optimise`, { body: {} }) }); } catch (e) { toast((e as Error).message, "err"); }
  }
  const mapDay = trip.days.find((d: any) => d.id === mapDayId);

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface" data-testid="trip-table">
        <div className="hidden grid-cols-[17rem_minmax(0,1fr)] border-b border-line bg-surface2 text-xs font-semibold uppercase tracking-wide text-muted md:grid">
          <div className="px-4 py-2.5">Date &amp; where I stay</div><div className="border-l border-line px-4 py-2.5">Itinerary</div>
        </div>
        {trip.days.map((d: any) => <DayRow key={d.id} day={d} trip={trip} mutate={mutate} setDay={setDay} refreshAll={refreshAll} onAdd={() => setAddDay(d)} onOptimise={() => propose(d)} onMap={() => setMapDayId(d.id)} />)}
      </div>

      <AddStopDialog open={!!addDay} onClose={() => setAddDay(null)} trip={trip} day={addDay} onAdded={(d) => { setDay(d); refreshAll(); }} />
      <OptimiseDialog proposal={opt?.proposal ?? null} onClose={() => setOpt(null)} onApply={async (order, drops) => { const day = opt!.day; await mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/optimise`, { method: "PUT", body: { order, dropStopIds: drops } }), (d: any) => { setDay(d); refreshAll(); toast("Optimisation applied"); }); setOpt(null); }} />
      {mapDay && <DayMap trip={trip} day={mapDay} onClose={() => setMapDayId(null)} />}
    </div>
  );
}

function fmtDay(date: string) { return new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); }

function DayRow({ day, trip, mutate, setDay, refreshAll, onAdd, onOptimise, onMap }: { day: any; trip: any; mutate: <T>(fn: () => Promise<T>, after?: (r: T) => void) => Promise<unknown>; setDay: (d: any) => void; refreshAll: () => void; onAdd: () => void; onOptimise: () => void; onMap: () => void }) {
  const toast = useToast(); const qc = useQueryClient();
  const [local, setLocal] = useState<any[] | null>(null); // optimistic order while a reorder request is in flight
  useEffect(() => setLocal(null), [day]);
  const stops: any[] = local ?? day.stops;
  const [line, setLine] = useState(""); const [menu, setMenu] = useState(false); const [showIssues, setShowIssues] = useState(false);
  const patchStop = (id: string, body: any) => mutate(() => api(`/api/stops/${id}`, { method: "PATCH", body }), (d: any) => { setDay(d); refreshAll(); });
  const delStop = (id: string) => mutate(() => api(`/api/stops/${id}`, { method: "DELETE" }), (d: any) => { setDay(d); refreshAll(); toast("Removed"); });
  const addStop = (body: any) => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/stops`, { body }), (r: any) => { setDay(r.day); refreshAll(); });
  const saveDay = (body: { city?: string; hotel?: string; notes?: string | null }) => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}`, { method: "PATCH", body }), () => qc.invalidateQueries({ queryKey: ["trip", trip.id] }));

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = stops.findIndex((s) => s.id === e.active.id), to = stops.findIndex((s) => s.id === e.over!.id);
    const next = arrayMove(stops, from, to); setLocal(next);
    mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/reorder`, { body: { stopIds: next.map((s) => s.id) } }), (d: any) => { setDay(d); setLocal(null); refreshAll(); });
  }
  function submitLine() {
    const t = line.trim(); if (!t) return;
    setLine(""); addStop({ kind: "FREE", title: t, durationMin: 60 });
  }
  const bad = day.counts.critical, warn = day.counts.warning;

  return (
    <section className="grid border-b border-line last:border-b-0 md:grid-cols-[17rem_minmax(0,1fr)]" data-testid="day-row" aria-label={`Day ${day.dayNo}`}>
      {/* LEFT: date, city, hotel for the night */}
      <div className="space-y-2 bg-surface2/50 px-4 py-4 md:border-r md:border-line">
        <div><div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Day {day.dayNo}</div><h3 className="font-display text-xl leading-tight">{fmtDay(day.date)}</h3></div>
        <label className="flex items-center gap-2"><MapPin className="size-4 shrink-0 text-muted" /><input aria-label={`City for day ${day.dayNo}`} defaultValue={day.city ?? ""} key={"c" + (day.city ?? "")} onBlur={(e) => e.target.value.trim() !== (day.city ?? "") && saveDay({ city: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} placeholder="City" className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 text-sm font-medium placeholder:font-normal placeholder:text-muted hover:border-line focus:border-accent focus:bg-surface focus:outline-none" /></label>
        <label className="flex items-center gap-2"><Bed className="size-4 shrink-0 text-muted" /><input aria-label={`Hotel for day ${day.dayNo}`} defaultValue={day.hotel ?? ""} key={"h" + (day.hotel ?? "")} onBlur={(e) => e.target.value.trim() !== (day.hotel ?? "") && saveDay({ hotel: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} placeholder="Hotel tonight" className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 text-sm placeholder:text-muted hover:border-line focus:border-accent focus:bg-surface focus:outline-none" /></label>
        {day.stops.length > 0 && <p className="pl-6 text-xs text-muted">{day.summary.plannedHours} h planned · {hm(day.summary.startMin)}–{hm(day.summary.endMin)}{day.summary.travelMin ? ` · ${fmtMin(day.summary.travelMin)} travelling` : ""}</p>}
      </div>

      {/* RIGHT: hour-by-hour */}
      <div className="min-w-0 px-3 py-3 md:px-4">
        {stops.length > 0 && (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ol data-testid="timeline">
                {stops.map((s, i) => <StopLine key={s.id} stop={s} prev={i ? stops[i - 1] : null} issues={day.issues.filter((x: any) => x.stopId === s.id)} onPatch={(b) => patchStop(s.id, b)} onDelete={() => delStop(s.id)} />)}
              </ol>
            </SortableContext>
          </DndContext>
        )}

        <div className={cn("flex flex-wrap items-center gap-2", stops.length > 0 && "mt-2")}>
          <input value={line} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitLine()} aria-label={`Add a line to day ${day.dayNo}`} data-testid="add-line" placeholder="Type a plan and press Enter, e.g. Check in at hotel"
            className="h-9 min-w-0 flex-1 basis-56 rounded-xl border border-dashed border-line bg-transparent px-3 text-sm placeholder:text-muted focus:border-accent focus:outline-none" />
          <Button size="sm" onClick={onAdd} data-testid="add-stop"><Plus className="size-3.5" />Saved place</Button>
          <div className="relative">
            <Button size="icon" variant="ghost" aria-label="More day actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal className="size-4" /></Button>
            {menu && (
              <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-line bg-surface p-1 shadow-card" onMouseLeave={() => setMenu(false)}>
                {[
                  { label: "Add meal break", icon: Utensils, on: () => addStop({ kind: "MEAL", durationMin: 60 }) },
                  { label: "Show on map", icon: MapPin, on: onMap },
                  { label: "Optimise order", icon: Wand2, on: onOptimise, disabled: stops.length < 2, testid: "optimise" },
                  { label: "Refine travel times", icon: Bus, on: () => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}`, { method: "POST", body: {} }), (d: any) => { setDay(d); refreshAll(); toast("Travel times refined"); }), disabled: stops.length < 2 },
                ].map((a) => <button key={a.label} disabled={a.disabled} data-testid={a.testid} onClick={() => { setMenu(false); a.on(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm hover:bg-surface2 disabled:opacity-40"><a.icon className="size-4 text-muted" />{a.label}</button>)}
              </div>
            )}
          </div>
        </div>

        {(bad > 0 || warn > 0) && (
          <div className="mt-2" data-testid="issues">
            <button onClick={() => setShowIssues(!showIssues)} aria-expanded={showIssues} className="flex items-center gap-1.5 text-xs font-medium text-warn"><AlertTriangle className="size-3.5" />{bad ? `${bad} conflict${bad > 1 ? "s" : ""}` : ""}{bad && warn ? " · " : ""}{warn ? `${warn} warning${warn > 1 ? "s" : ""}` : ""}<ChevronDown className={cn("size-3.5 transition", showIssues && "rotate-180")} /></button>
            {showIssues && (
              <ul className="mt-1.5 space-y-1">
                {day.issues.map((i: any, n: number) => { const Ic = SEV_ICON[i.severity as keyof typeof SEV_ICON]; return (
                  <li key={n} className={cn("flex items-start gap-2 text-[13px]", i.overridden && "opacity-50")}><Ic className={cn("mt-0.5 size-3.5 shrink-0", SEV_CLS[i.severity as keyof typeof SEV_CLS])} /><span className="min-w-0 flex-1">{i.message}{i.overridden && " (acknowledged)"}</span>
                    {i.stopId && i.severity !== "critical" && <button className="shrink-0 text-xs underline" onClick={() => mutate(() => api(`/api/stops/${i.stopId}`, { method: "PATCH", body: { acknowledge: { code: i.code, on: !!i.overridden } } }), (d: any) => { setDay(d); refreshAll(); })}>{i.overridden ? "Undo" : "Proceed anyway"}</button>}</li>
                ); })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function StopLine({ stop: s, prev, issues, onPatch, onDelete }: { stop: any; prev: any | null; issues: any[]; onPatch: (b: any) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.id });
  const [open, setOpen] = useState(false);
  const worst = issues.filter((i) => !i.overridden).sort((a, b) => ({ critical: 0, warning: 1, suggestion: 2 } as any)[a.severity] - ({ critical: 0, warning: 1, suggestion: 2 } as any)[b.severity])[0];
  const name = s.place?.name ?? s.title ?? "Stop";
  const prevName = prev ? prev.place?.name ?? prev.title ?? "previous stop" : "";
  const Ic = worst ? SEV_ICON[worst.severity as keyof typeof SEV_ICON] : null;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative", isDragging && "z-20 opacity-90")} data-testid="stop">
      {prev && <Leg stop={s} from={prevName} to={name} onPatch={onPatch} />}
      <div className="group flex flex-wrap items-start gap-x-1.5 gap-y-0.5 rounded-xl py-1 hover:bg-surface2/60">
        <button {...attributes} {...listeners} aria-label={`Drag to reorder ${name}`} className="mt-1 touch-none cursor-grab rounded-md p-1 text-muted/50 hover:bg-surface2 hover:text-muted active:cursor-grabbing"><GripVertical className="size-4" /></button>
        <div className="flex shrink-0 items-center gap-1 pt-0.5">
          <input aria-label={`Arrival time for ${name}`} inputMode="numeric" defaultValue={hm(s.arriveMin)} key={s.arriveMin} maxLength={5} title={s.confirmed ? "Time is fixed — clear it with “Un-fix time” in details" : "Type a time (e.g. 14:30) to fix it"}
            onBlur={(e) => { const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(e.target.value.trim()); if (!m || +m[1] > 23 || +m[2] > 59) { e.target.value = hm(s.arriveMin); return; } const v = +m[1] * 60 + +m[2] + (s.arriveMin >= 1440 ? 1440 : 0); if (v !== s.arriveMin) onPatch({ arriveMin: v }); }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className={cn("w-[3.4rem] rounded-md bg-transparent px-1 text-sm font-semibold tabular-nums hover:bg-surface2 focus:bg-surface focus:outline-none focus:ring-1 focus:ring-accent", s.confirmed && "text-accent")} />
          <span className="text-xs tabular-nums text-muted" aria-label="Departure time">– {hm(s.departMin)}</span>
        </div>
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex items-center gap-2">
            {s.place ? <Link href={`/places/${s.place.id}`} className="truncate font-medium hover:text-accent">{name}</Link>
              : <input aria-label="Stop title" defaultValue={name} onBlur={(e) => e.target.value !== name && e.target.value.trim() && onPatch({ title: e.target.value.trim() })} className="min-w-0 flex-1 bg-transparent font-medium focus:outline-none" />}
            {s.kind === "MEAL" && <Utensils className="size-3.5 shrink-0 text-muted" />}
            {Ic && <Ic className={cn("size-4 shrink-0", SEV_CLS[worst.severity as keyof typeof SEV_CLS])} aria-label={worst.message} />}
            {s.waitMin > 0 && <Badge>{fmtMin(s.waitMin)} idle</Badge>}
            {s.bookingRequired && <Badge tone={s.booking ? "good" : "warn"}>{s.booking ? "Booked" : "Book"}</Badge>}
          </div>
          {s.place?.address && <div className="truncate text-xs text-muted">{s.place.address}</div>}
          {open && (
            <div className="mt-2 space-y-2 pb-1">
              <Textarea defaultValue={s.notes ?? ""} rows={2} onBlur={(e) => e.target.value !== (s.notes ?? "") && onPatch({ notes: e.target.value || null })} placeholder="Notes: tickets, what to try, meeting point…" aria-label="Notes" />
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input defaultValue={s.booking ?? ""} onBlur={(e) => e.target.value !== (s.booking ?? "") && onPatch({ booking: e.target.value || null })} placeholder="Booking / confirmation #" aria-label="Booking info" />
                <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={s.bookingRequired} onChange={(e) => onPatch({ bookingRequired: e.target.checked })} />Booking required</label>
              </div>
              <div className="flex flex-wrap gap-2">
                {s.confirmed && <Button size="sm" onClick={() => onPatch({ arriveMin: null })}>Un-fix time</Button>}
                {s.place && <a href={mapsDirections(s.place)} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-xl border border-line px-3 text-[13px] hover:bg-surface2">Directions</a>}
                <Button size="sm" variant="danger" onClick={onDelete} aria-label={`Remove ${name}`}><Trash2 className="size-3.5" />Remove</Button>
              </div>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center rounded-lg" role="group" aria-label="Visit duration">
          <button aria-label="Shorter" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink" onClick={() => onPatch({ durationMin: Math.max(5, s.durationMin - 15) })}><Minus className="size-3.5" /></button>
          <span className="min-w-12 text-center text-sm tabular-nums">{fmtMin(s.durationMin)}</span>
          <button aria-label="Longer" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink" onClick={() => onPatch({ durationMin: s.durationMin + 15 })}><Plus className="size-3.5" /></button>
        </div>
        <button aria-label={open ? "Hide details" : "Details"} className="mt-0.5 rounded-md p-1 text-muted hover:bg-surface2" onClick={() => setOpen(!open)}><ChevronDown className={cn("size-4 transition", open && "rotate-180")} /></button>
      </div>
    </li>
  );
}

/** The "moving time from A to B" line between two stops. */
function Leg({ stop: s, from, to, onPatch }: { stop: any; from: string; to: string; onPatch: (b: any) => void }) {
  const Mode = MODES.find((m) => m.id === s.travelMode) ?? MODES[0];
  const [edit, setEdit] = useState(false); const [modes, setModes] = useState(false);
  const has = s.legMin > 0;
  return (
    <div className="ml-8 flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 border-l-2 border-dashed border-line py-1 pl-4 text-xs text-muted" data-testid="leg">
      <span className="relative">
        <button aria-label={`Travel mode: ${Mode.label}`} title={Mode.label} onClick={() => setModes(!modes)} className="grid size-6 place-items-center rounded-full border border-line bg-surface hover:text-ink"><Mode.icon className="size-3" /></button>
        {modes && <span className="absolute left-0 top-full z-20 mt-1 flex rounded-full border border-line bg-surface p-0.5 shadow-card" role="group" aria-label="Travel mode">
          {MODES.map((m) => <button key={m.id} aria-label={m.label} title={m.label} aria-pressed={m.id === s.travelMode} onClick={() => { setModes(false); m.id !== s.travelMode && onPatch({ travelMode: m.id }); }} className={cn("grid size-6 place-items-center rounded-full", m.id === s.travelMode ? "bg-navy text-white dark:bg-accent dark:text-accentink" : "hover:text-ink")}><m.icon className="size-3" /></button>)}
        </span>}
      </span>
      {edit ? <input autoFocus type="number" min={0} defaultValue={s.legMin || ""} className="h-7 w-16 rounded-lg border border-line bg-surface px-2 text-xs" aria-label="Travel minutes" onBlur={(e) => { setEdit(false); const n = Number(e.target.value); if (e.target.value !== "" && n !== s.legMin && n >= 0) onPatch({ travelMin: n }); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        : <button className="font-medium hover:text-ink" onClick={() => setEdit(true)} title="Click to set the travel time">{has ? <>{fmtMin(s.legMin)}{s.legMeters ? ` · ${fmtDist(s.legMeters)}` : ""}</> : "+ travel time"}</button>}
      {has && <span className="hidden truncate sm:inline">{from} → {to}</span>}
      {has && s.legSource !== "osm-routing" && s.legSource !== "manual" && <span title="Straight-line estimate, not a real route. Use “Refine travel times” for a road route." className="rounded-full bg-surface2 px-1.5 text-[10px]">estimate</span>}
    </div>
  );
}

function DayMap({ trip, day, onClose }: { trip: any; day: any; onClose: () => void }) {
  const [roads, setRoads] = useState(false); const [sel, setSel] = useState<string | null>(null);
  const placed = day.stops.filter((s: any) => s.place);
  const polys = useQuery({ queryKey: ["polylines", day.id, day.stops.map((s: any) => s.id + s.travelMode).join()], enabled: roads && placed.length > 1, queryFn: () => api<{ available: boolean; legs: { toStopId: string; polyline: string | null }[] }>(`/api/trips/${trip.id}/days/${day.id}/polylines`), staleTime: 300_000 });
  const markers: MapMarker[] = useMemo(() => placed.map((s: any) => ({ id: s.id, lat: s.place.lat, lng: s.place.lng, label: String(day.stops.indexOf(s) + 1), title: s.place.name, color: s.id === sel ? "#0e1e2c" : "#d4502a" })), [day.stops, sel]); // eslint-disable-line
  const paths: MapPath[] = useMemo(() => {
    const out: MapPath[] = [];
    for (let i = 1; i < placed.length; i++) { const leg = polys.data?.legs.find((l) => l.toStopId === placed[i].id); out.push({ points: leg?.polyline ? decodePolyline(leg.polyline) : [placed[i - 1].place, placed[i].place], dashed: !leg?.polyline }); }
    return out;
  }, [placed, polys.data]);
  return (
    <Dialog open onClose={onClose} title={`Day ${day.dayNo} map`} wide footer={<Button onClick={() => setRoads(!roads)} aria-pressed={roads}>{roads ? "Hide road lines" : "Show road lines"}</Button>}>
      {placed.length ? <MapView className="h-[60dvh] overflow-hidden rounded-2xl border border-line" markers={markers} paths={paths} selectedId={sel} onSelect={setSel} /> : <p className="py-8 text-center text-sm text-muted">Add saved places to this day to see them on the map.</p>}
    </Dialog>
  );
}

function AddStopDialog({ open, onClose, trip, day, onAdded }: { open: boolean; onClose: () => void; trip: any; day: any; onAdded: (d: any) => void }) {
  const toast = useToast(); const [q, setQ] = useState(""); const [busy, setBusy] = useState<string | null>(null);
  const res = useQuery({ queryKey: ["places", "stop-add", q, trip.country?.code], enabled: open, queryFn: () => api<{ items: any[] }>(`/api/places?pageSize=30&sort=name${q ? `&q=${encodeURIComponent(q)}` : ""}${!q && trip.country ? `&country=${trip.country.code}` : ""}`) });
  const used = new Set(trip.days.flatMap((d: any) => d.stops.map((s: any) => s.place?.id)));
  return (
    <Dialog open={open} onClose={onClose} title={`Add to Day ${day?.dayNo ?? ""}`}>
      <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your saved places…" aria-label="Search saved places" />
      <p className="mt-2 text-xs text-muted">{q ? "Search results" : trip.country ? `Showing places in ${trip.country.name}` : "All saved places"} · Need something new? <Link href="/" className="text-accent underline">Explore</Link> and use “Itinerary” on any card.</p>
      <ul className="mt-3 max-h-[50dvh] space-y-1 overflow-y-auto">
        {res.data?.items.map((p) => (
          <li key={p.id}><button disabled={!!busy} data-testid="pick-place" onClick={async () => { setBusy(p.id); try { const r = await api(`/api/trips/${trip.id}/days/${day.id}/stops`, { body: { placeId: p.id } }); onAdded(r.day); toast(`Added ${p.name}`); onClose(); } catch (e) { toast((e as Error).message, "err"); } setBusy(null); }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface2 disabled:opacity-50"><span className="size-2.5 shrink-0 rounded-full" style={{ background: catColor(p.category?.name) }} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{[p.category?.name, p.city].filter(Boolean).join(" · ")}</span></span>{used.has(p.id) && <Badge>In itinerary</Badge>}{busy === p.id ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4 text-muted" />}</button></li>
        ))}
        {res.data && !res.data.items.length && <li className="py-6 text-center text-sm text-muted">No saved places match.</li>}
      </ul>
    </Dialog>
  );
}

function OptimiseDialog({ proposal: p, onClose, onApply }: { proposal: any; onClose: () => void; onApply: (order: string[], drops: string[]) => Promise<void> }) {
  const [drops, setDrops] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  useEffect(() => setDrops([]), [p]);
  if (!p) return <Dialog open={false} onClose={onClose}>{null}</Dialog>;
  const name = (id: string) => p.stopsRef.find((s: any) => s.id === id)?.name ?? "Stop";
  const d = (a: number, b: number, unit: string) => { const x = b - a; return x === 0 ? "no change" : `${x > 0 ? "+" : ""}${Math.round(x)} ${unit}`; };
  return (
    <Dialog open onClose={onClose} title="Optimisation proposal" wide footer={<><Button onClick={onClose}>Discard</Button><Button variant="primary" loading={busy} disabled={!p.changed && !drops.length} onClick={async () => { setBusy(true); await onApply(p.order, drops); setBusy(false); }}>Apply changes</Button></>}>
      <div className="space-y-4">
        <Notice tone="info">Nothing has changed yet. Review the proposal — stops you pinned (🔒) stay exactly where they are.</Notice>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line text-center">
          {[["Travel time", `${p.before.travelMin} → ${p.after.travelMin} min`, d(p.before.travelMin, p.after.travelMin, "min")], ["Day ends", `${hm(p.before.endMin)} → ${hm(p.after.endMin)}`, d(p.before.endMin, p.after.endMin, "min")], ["Conflicts", `${p.before.critical + p.before.warnings} → ${p.after.critical + p.after.warnings}`, ""]].map(([k, v, sub]) => <div key={k} className="bg-surface p-3"><div className="text-[11px] uppercase tracking-wide text-muted">{k}</div><div className="font-display text-lg">{v}</div><div className="text-xs text-muted">{sub}</div></div>)}
        </div>
        {p.changes.length > 0 ? <div><h3 className="mb-2 text-lg">What moves</h3><ul className="space-y-1.5">{p.changes.map((c: any) => <li key={c.stopId} className="flex items-center justify-between rounded-xl bg-surface2 px-3 py-2 text-sm"><span className="font-medium">{c.name}</span><span className="text-muted">#{c.fromIndex + 1} → #{c.toIndex + 1} · {hm(c.fromArrive)} → {hm(c.toArrive)}</span></li>)}</ul></div> : <p className="text-sm text-muted">The current order is already the best found.</p>}
        {p.suggestedDrops.length > 0 && <div><h3 className="mb-1 text-lg">Doesn&apos;t fit?</h3><p className="mb-2 text-sm text-muted">The day still runs late. You can choose to remove the lowest-priority stops (optional):</p>{p.suggestedDrops.map((s: any) => <label key={s.stopId} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface2"><input type="checkbox" className="accent-[var(--accent)]" checked={drops.includes(s.stopId)} onChange={(e) => setDrops(e.target.checked ? [...drops, s.stopId] : drops.filter((x) => x !== s.stopId))} />Remove <b>{name(s.stopId)}</b><span className="text-muted">— {s.reason}</span></label>)}</div>}
        {p.notes.map((n: string) => <p key={n} className="text-xs text-muted">• {n}</p>)}
        <p className="text-xs text-muted">Method: {p.method === "exhaustive" ? "exhaustive search of all orderings" : "nearest-neighbour + 2-opt"} · routing: {p.routing} · scoring weighs travel time, opening hours, priority and your day-end preference.</p>
      </div>
    </Dialog>
  );
}
