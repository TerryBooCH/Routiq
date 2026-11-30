"use client";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertOctagon, AlertTriangle, Bike, Bus, Car, Check, ChevronDown, Footprints, GripVertical, Info, Lock, LockOpen, Minus, Plus, Route as RouteIcon, Sparkles, Trash2, Utensils, Wand2, Coffee, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Dialog, ErrorNote, Input, Notice, Textarea, Stars, useToast } from "@/components/ui";
import { MapView, type MapMarker, type MapPath } from "@/components/map";
import { api, cn, fmtDist, fmtMin, hm, parseHM } from "@/lib/client/api";
import { decodePolyline } from "@/lib/client/polyline";
import { catColor, Thumb } from "@/components/place/shared";
import { mapsDirections } from "@/lib/client/links";

const MODES = [
  { id: "WALK", icon: Footprints, label: "Walk" }, { id: "TRANSIT", icon: Bus, label: "Public transport" }, { id: "DRIVE", icon: Car, label: "Drive" }, { id: "BICYCLE", icon: Bike, label: "Cycle" },
] as const;

const SEV = {
  critical: { icon: AlertOctagon, cls: "text-bad bg-bad/10 border-bad/25", label: "Critical" },
  warning: { icon: AlertTriangle, cls: "text-warn bg-warn/10 border-warn/25", label: "Warning" },
  suggestion: { icon: Info, cls: "text-muted bg-surface2 border-line", label: "Suggestion" },
} as const;

export function Itinerary({ trip }: { trip: any }) {
  const qc = useQueryClient(); const toast = useToast();
  const [dayIdx, setDayIdx] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [roads, setRoads] = useState(false); const [addOpen, setAddOpen] = useState(false); const [opt, setOpt] = useState<any>(null); const [optBusy, setOptBusy] = useState(false); const [mapOpen, setMapOpen] = useState(false);
  const day = trip.days[Math.min(dayIdx, trip.days.length - 1)];
  const [local, setLocal] = useState<any>(null); // optimistic order
  useEffect(() => setLocal(null), [day?.id, trip]);
  const shown = local ?? day;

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
  const patchStop = (id: string, body: any) => mutate(() => api(`/api/stops/${id}`, { method: "PATCH", body }), (d: any) => { setDay(d); refreshAll(); });
  const delStop = (id: string) => mutate(() => api(`/api/stops/${id}`, { method: "DELETE" }), (d: any) => { setDay(d); refreshAll(); toast("Stop removed"); });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = shown.stops.findIndex((s: any) => s.id === e.active.id), to = shown.stops.findIndex((s: any) => s.id === e.over!.id);
    const stops = arrayMove(shown.stops, from, to);
    setLocal({ ...shown, stops });
    mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/reorder`, { body: { stopIds: stops.map((s: any) => s.id) } }), (d: any) => { setDay(d); setLocal(null); refreshAll(); });
  }

  const polys = useQuery({ queryKey: ["polylines", day?.id, shown?.stops.map((s: any) => s.id + s.travelMode).join()], enabled: roads && !!day && day.stops.length > 1, queryFn: () => api<{ available: boolean; legs: { toStopId: string; polyline: string | null }[] }>(`/api/trips/${trip.id}/days/${day.id}/polylines`), staleTime: 300_000 });
  const placed = shown.stops.filter((s: any) => s.place);
  const markers: MapMarker[] = useMemo(() => placed.map((s: any, i: number) => ({ id: s.id, lat: s.place.lat, lng: s.place.lng, label: String(shown.stops.indexOf(s) + 1), title: s.place.name, color: s.id === sel ? "#0e1e2c" : "#d4502a" })), [shown.stops, sel]); // eslint-disable-line
  const paths: MapPath[] = useMemo(() => {
    const out: MapPath[] = [];
    for (let i = 1; i < placed.length; i++) {
      const leg = polys.data?.legs.find((l) => l.toStopId === placed[i].id);
      out.push({ points: leg?.polyline ? decodePolyline(leg.polyline) : [placed[i - 1].place, placed[i].place], dashed: !leg?.polyline });
    }
    return out;
  }, [placed, polys.data]);

  async function propose() {
    setOptBusy(true);
    try { setOpt(await api(`/api/trips/${trip.id}/days/${day.id}/optimise`, { body: {} })); } catch (e) { toast((e as Error).message, "err"); }
    setOptBusy(false);
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="tablist" aria-label="Trip days">
          {trip.days.map((d: any, i: number) => (
            <button key={d.id} role="tab" aria-selected={i === dayIdx} onClick={() => setDayIdx(i)} data-testid={`day-tab-${d.dayNo}`}
              className={cn("relative shrink-0 rounded-2xl border px-4 py-2 text-left transition", i === dayIdx ? "border-navy bg-navy text-white dark:border-accent dark:bg-accent dark:text-accentink" : "border-line bg-surface hover:bg-surface2")}>
              <div className="text-[11px] uppercase tracking-wide opacity-70">Day {d.dayNo}</div>
              <div className="text-sm font-medium">{new Date(d.date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</div>
              <div className="text-[11px] opacity-70">{d.stops.length} stop{d.stops.length === 1 ? "" : "s"}</div>
              {(d.counts.critical > 0 || d.counts.warning > 0) && <span className={cn("absolute right-2 top-2 size-2 rounded-full", d.counts.critical ? "bg-bad" : "bg-warn")} aria-label={d.counts.critical ? "has conflicts" : "has warnings"} />}
            </button>
          ))}
        </div>

        <DaySummary day={shown} trip={trip} />

        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setAddOpen(true)} data-testid="add-stop"><Plus className="size-4" />Add place</Button>
          <Button onClick={() => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/stops`, { body: { kind: "MEAL", durationMin: 60 } }), (r: any) => { setDay(r.day); refreshAll(); })}><Utensils className="size-4" />Meal break</Button>
          <Button onClick={() => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/stops`, { body: { kind: "FREE", durationMin: 30, title: "Free time" } }), (r: any) => { setDay(r.day); refreshAll(); })}><Coffee className="size-4" />Free time</Button>
          <Button onClick={propose} loading={optBusy} disabled={shown.stops.length < 2} data-testid="optimise"><Wand2 className="size-4" />Optimise day</Button>
          <Button disabled={shown.stops.length < 2} title={`Replace estimates with real routes from the free OpenStreetMap router (walk, cycle, drive). ${Math.max(0, shown.stops.length - 1)} short lookups.`} onClick={() => mutate(() => api(`/api/trips/${trip.id}/days/${day.id}`, { method: "POST", body: {} }), (d: any) => { setDay(d); refreshAll(); toast("Travel times refined"); })}>Refine travel times</Button>
          <Button onClick={() => setRoads(!roads)} aria-pressed={roads} title="Draws real walking/cycling/driving lines from the free OpenStreetMap router (one lookup per leg, remembered)."><RouteIcon className="size-4" />{roads ? "Hide road lines" : "Show road lines"}</Button>
          <Button className="xl:hidden" onClick={() => setMapOpen(!mapOpen)}>{mapOpen ? "Hide map" : "Show map"}</Button>
        </div>

        {mapOpen && <MapView className="mt-4 h-72 overflow-hidden rounded-2xl border border-line xl:hidden" markers={markers} paths={paths} selectedId={sel} onSelect={setSel} />}

        <Issues day={shown} onAck={(stopId, code, on) => stopId && patchStop(stopId, { acknowledge: { code, on } })} />

        <div className="mt-4">
          {shown.stops.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line px-6 py-12 text-center"><RouteIcon className="mx-auto size-8 text-muted" /><h3 className="mt-3 text-xl">Nothing planned for this day</h3><p className="mx-auto mt-1 max-w-sm text-sm text-muted">Add places from My Places, or let Maximum Coverage mode suggest more after you add a few anchors.</p><Button className="mt-4" variant="primary" onClick={() => setAddOpen(true)}>Add your first stop</Button></div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={shown.stops.map((s: any) => s.id)} strategy={verticalListSortingStrategy}>
                <ol className="relative" data-testid="timeline">
                  {shown.stops.map((s: any, i: number) => (
                    <StopRow key={s.id} stop={s} index={i} first={i === 0} selected={sel === s.id} onSelect={() => setSel(s.id)} issues={shown.issues.filter((x: any) => x.stopId === s.id)}
                      onPatch={(b) => patchStop(s.id, b)} onDelete={() => delStop(s.id)} />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          )}
        </div>

        <DayNotes day={shown} trip={trip} />
      </div>

      <div className="hidden xl:block">
        <div className="sticky top-20 space-y-3">
          <MapView className="h-[calc(100dvh-10rem)] overflow-hidden rounded-3xl border border-line" markers={markers} paths={paths} selectedId={sel} onSelect={setSel} />
        </div>
      </div>

      <AddStopDialog open={addOpen} onClose={() => setAddOpen(false)} trip={trip} day={day} onAdded={(d) => { setDay(d); refreshAll(); }} />
      <OptimiseDialog proposal={opt} onClose={() => setOpt(null)} onApply={async (order, drops) => { await mutate(() => api(`/api/trips/${trip.id}/days/${day.id}/optimise`, { method: "PUT", body: { order, dropStopIds: drops } }), (d: any) => { setDay(d); refreshAll(); toast("Optimisation applied"); }); setOpt(null); }} />
    </div>
  );
}

function DaySummary({ day, trip }: { day: any; trip: any }) {
  const s = day.summary;
  const items = [
    ["Planned", s.stops ? `${s.plannedHours} h` : "—", s.stops ? `${hm(s.startMin)}–${hm(s.endMin)}` : ""], ["Travel", s.stops ? fmtMin(s.travelMin) : "—", ""],
    ["Walking", fmtDist(s.walkMeters) || "—", ""], ["Est. cost", s.estCost ? s.estCost.toLocaleString() : "—", "from place estimates"], ["Spent", day.stops.reduce((a: number, x: any) => a + x.spent, 0).toFixed(0), "SGD logged"],
  ];
  return (
    <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-5" aria-label="Day summary">
      {items.map(([k, v, sub]) => <div key={k} className="bg-surface px-3.5 py-3"><div className="text-[11px] uppercase tracking-wide text-muted">{k}</div><div className="font-display text-xl">{v}</div><div className="truncate text-[11px] text-muted">{sub}</div></div>)}
    </div>
  );
}

function Issues({ day, onAck }: { day: any; onAck: (stopId: string | undefined, code: string, on: boolean) => void }) {
  const [open, setOpen] = useState(true);
  const active = day.issues.filter((i: any) => !i.overridden); const ack = day.issues.filter((i: any) => i.overridden);
  if (!day.issues.length) return day.stops.length ? <div className="mt-3 flex items-center gap-2 rounded-xl bg-good/10 px-3.5 py-2.5 text-sm text-good"><Check className="size-4" />No conflicts. Schedule is valid for opening hours and travel time.</div> : null;
  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface" data-testid="issues">
      <button className="flex w-full items-center justify-between px-4 py-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="flex items-center gap-2 text-sm font-medium">Schedule check
          {day.counts.critical > 0 && <Badge tone="bad">{day.counts.critical} critical</Badge>}{day.counts.warning > 0 && <Badge tone="warn">{day.counts.warning} warning</Badge>}{day.counts.suggestion > 0 && <Badge>{day.counts.suggestion} suggestion</Badge>}</span>
        <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="space-y-1.5 border-t border-line p-3">
          {[...active, ...ack].map((i: any, n: number) => {
            const S = SEV[i.severity as keyof typeof SEV];
            return (
              <li key={n} className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2 text-[13px]", S.cls, i.overridden && "opacity-55")}>
                <S.icon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1 text-ink"><span className="font-medium">{S.label}:</span> {i.message}{i.overridden && <span className="ml-1 text-muted">(acknowledged)</span>}</div>
                {i.stopId && i.severity !== "critical" && <button className="shrink-0 text-xs font-medium underline-offset-2 hover:underline" onClick={() => onAck(i.stopId, i.code, !!i.overridden)}>{i.overridden ? "Undo" : "Proceed anyway"}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function StopRow({ stop: s, index, first, selected, onSelect, issues, onPatch, onDelete }: { stop: any; index: number; first: boolean; selected: boolean; onSelect: () => void; issues: any[]; onPatch: (b: any) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.id });
  const [open, setOpen] = useState(false);
  const worst = issues.filter((i) => !i.overridden).sort((a, b) => ({ critical: 0, warning: 1, suggestion: 2 } as any)[a.severity] - ({ critical: 0, warning: 1, suggestion: 2 } as any)[b.severity])[0];
  const name = s.place?.name ?? s.title ?? "Stop";
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative", isDragging && "z-20 opacity-90")} data-testid="stop">
      {!first && <Leg stop={s} onPatch={onPatch} />}
      <div onClick={onSelect} className={cn("group flex gap-3 rounded-2xl border bg-surface p-3 transition", selected ? "border-accent ring-2 ring-accent/20" : "border-line hover:shadow-card", worst?.severity === "critical" && "border-bad/50")}>
        <div className="flex flex-col items-center gap-2">
          <button {...attributes} {...listeners} aria-label={`Drag to reorder ${name}`} className="touch-none cursor-grab rounded-lg p-1 text-muted hover:bg-surface2 active:cursor-grabbing"><GripVertical className="size-4" /></button>
          <div className="grid size-7 place-items-center rounded-full bg-navy text-xs font-semibold text-white dark:bg-accent dark:text-accentink">{index + 1}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            {s.kind === "PLACE" ? <Thumb name={name} className="hidden size-14 shrink-0 rounded-xl sm:grid" category={undefined} /> : <div className="hidden size-14 shrink-0 place-items-center rounded-xl bg-surface2 sm:grid">{s.kind === "MEAL" ? <Utensils className="size-5 text-muted" /> : <Coffee className="size-5 text-muted" />}</div>}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {s.place ? <Link href={`/places/${s.place.id}`} className="truncate font-display text-lg hover:text-accent" onClick={(e) => e.stopPropagation()}>{name}</Link> : <input aria-label="Stop title" defaultValue={name} onBlur={(e) => e.target.value !== name && onPatch({ title: e.target.value })} className="min-w-0 flex-1 bg-transparent font-display text-lg focus:outline-none" />}
                {worst && (() => { const S = SEV[worst.severity as keyof typeof SEV]; return <S.icon className={cn("size-4 shrink-0", worst.severity === "critical" ? "text-bad" : worst.severity === "warning" ? "text-warn" : "text-muted")} aria-label={S.label} />; })()}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                {s.place?.gRating != null && <span>★ {s.place.gRating.toFixed(1)}</span>}{s.place?.address && <span className="truncate max-w-48">{s.place.address}</span>}{s.spent > 0 && <span>spent {s.spent.toFixed(0)}</span>}
              </div>
            </div>
            <button aria-label={open ? "Collapse" : "Expand details"} className="rounded-lg p-1.5 text-muted hover:bg-surface2" onClick={(e) => { e.stopPropagation(); setOpen(!open); }}><ChevronDown className={cn("size-4 transition", open && "rotate-180")} /></button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-1 rounded-xl bg-surface2 px-1.5 py-1">
              <input type="time" aria-label={`Arrival time for ${name}`} value={hm(s.arriveMin)} onChange={(e) => e.target.value && onPatch({ arriveMin: parseHM(e.target.value) + (s.arriveMin >= 1440 ? 1440 : 0) })} className="w-[5.2rem] bg-transparent text-sm font-semibold tabular-nums focus:outline-none" />
              <span className="text-muted">→</span><span className="px-1 text-sm tabular-nums" aria-label="Departure time">{hm(s.departMin)}</span>
              <button aria-label={s.confirmed ? "Unpin time" : "Pin this time"} aria-pressed={s.confirmed} title={s.confirmed ? "Time is pinned — optimisation won't move it. Click to unpin." : "Pin this time so it is never moved automatically"} onClick={() => onPatch(s.confirmed ? { arriveMin: null } : { confirmed: true })} className={cn("ml-0.5 rounded-md p-1", s.confirmed ? "text-accent" : "text-muted hover:text-ink")}>{s.confirmed ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}</button>
            </div>
            <div className="flex items-center rounded-xl bg-surface2" role="group" aria-label="Visit duration">
              <button aria-label="Shorter" className="grid size-8 place-items-center rounded-l-xl hover:bg-line" onClick={() => onPatch({ durationMin: Math.max(5, s.durationMin - 15) })}><Minus className="size-3.5" /></button>
              <span className="min-w-14 px-1 text-center text-sm tabular-nums">{fmtMin(s.durationMin)}</span>
              <button aria-label="Longer" className="grid size-8 place-items-center rounded-r-xl hover:bg-line" onClick={() => onPatch({ durationMin: s.durationMin + 15 })}><Plus className="size-3.5" /></button>
            </div>
            {s.waitMin > 0 && <Badge>{fmtMin(s.waitMin)} idle</Badge>}
            {s.bookingRequired && <Badge tone={s.booking ? "good" : "warn"}>{s.booking ? "Booked" : "Booking needed"}</Badge>}
          </div>

          {open && (
            <div className="mt-3 space-y-3 border-t border-line pt-3" onClick={(e) => e.stopPropagation()}>
              <label className="block"><span className="text-xs font-medium uppercase tracking-wide text-muted">Notes</span><Textarea defaultValue={s.notes ?? ""} rows={2} onBlur={(e) => e.target.value !== (s.notes ?? "") && onPatch({ notes: e.target.value || null })} placeholder="Tickets, what to try, meeting point…" /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="text-xs font-medium uppercase tracking-wide text-muted">Booking info</span><Input defaultValue={s.booking ?? ""} onBlur={(e) => e.target.value !== (s.booking ?? "") && onPatch({ booking: e.target.value || null })} placeholder="Confirmation #, URL…" /></label>
                <div><span className="text-xs font-medium uppercase tracking-wide text-muted">Priority</span><div className="flex h-10 items-center gap-4"><Stars value={s.priority} onChange={(n) => n && onPatch({ priority: n })} /><label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={s.bookingRequired} onChange={(e) => onPatch({ bookingRequired: e.target.checked })} />Booking required</label></div></div>
              </div>
              <div className="flex flex-wrap gap-2">{s.place && <a href={mapsDirections(s.place)} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] hover:bg-surface2">Directions</a>}<Button size="sm" variant="danger" onClick={onDelete} aria-label={`Remove ${name}`}><Trash2 className="size-3.5" />Remove</Button></div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function Leg({ stop: s, onPatch }: { stop: any; onPatch: (b: any) => void }) {
  const Mode = MODES.find((m) => m.id === s.travelMode)!;
  const [edit, setEdit] = useState(false);
  return (
    <div className="ml-[1.35rem] flex items-center gap-2 border-l-2 border-dashed border-line py-1.5 pl-5" data-testid="leg">
      <div className="flex rounded-full border border-line bg-surface p-0.5" role="group" aria-label="Travel mode">
        {MODES.map((m) => <button key={m.id} aria-label={m.label} title={m.label} aria-pressed={m.id === s.travelMode} onClick={() => m.id !== s.travelMode && onPatch({ travelMode: m.id })} className={cn("grid size-6 place-items-center rounded-full transition", m.id === s.travelMode ? "bg-navy text-white dark:bg-accent dark:text-accentink" : "text-muted hover:text-ink")}><m.icon className="size-3" /></button>)}
      </div>
      {edit ? <input autoFocus type="number" min={0} defaultValue={s.legMin} className="h-7 w-16 rounded-lg border border-line bg-surface px-2 text-xs" aria-label="Travel minutes" onBlur={(e) => { setEdit(false); const n = Number(e.target.value); if (n !== s.legMin && n >= 0) onPatch({ travelMin: n }); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        : <button className="text-xs text-muted hover:text-ink" onClick={() => setEdit(true)} title="Click to override travel time"><Mode.icon className="mr-1 inline size-3" />{fmtMin(s.legMin)}{s.legMeters ? ` · ${fmtDist(s.legMeters)}` : ""}</button>}
      <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-medium", s.legSource === "osm-routing" ? "bg-good/15 text-good" : s.legSource === "manual" ? "bg-accent/15 text-accent" : "bg-surface2 text-muted")} title={s.legSource === "osm-routing" ? "Computed with OpenStreetMap routing" : s.legSource === "manual" ? "You set this manually" : "Straight-line estimate — not a real route"}>{s.legSource === "osm-routing" ? "Road route" : s.legSource === "manual" ? "manual" : "estimate"}</span>
    </div>
  );
}

function DayNotes({ day, trip }: { day: any; trip: any }) {
  const qc = useQueryClient();
  return (
    <div className="mt-6"><label className="block"><span className="text-xs font-medium uppercase tracking-wide text-muted">Day notes</span>
      <Textarea defaultValue={day.notes ?? ""} key={day.id} placeholder="Reminders for this day…" onBlur={async (e) => { if (e.target.value !== (day.notes ?? "")) { await api(`/api/trips/${trip.id}/days/${day.id}`, { method: "PATCH", body: { notes: e.target.value || null } }); qc.invalidateQueries({ queryKey: ["trip", trip.id] }); } }} /></label></div>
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
