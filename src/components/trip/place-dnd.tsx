"use client";
/**
 * Drag places around the plan: within a stop, into another stop, or onto another day.
 * Mouse: drag the dot. Touch: press and hold the dot, then drag. Keyboard: focus the dot, Space to pick up,
 * arrow keys to move, Space to drop, Esc to cancel.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/client/api";
import type { Day, Item } from "@/lib/itinerary";
import { useTrip } from "./context";

const STOP = "stop:";

/** Where a place is: its day, stop and position. */
export function findItem(days: Day[], itemId: string) {
  for (const d of days) for (const e of d.entries) {
    if (e.kind !== "activity") continue;
    const i = e.items.findIndex((x) => x.id === itemId);
    if (i >= 0) return { day: d.id, stop: e.id, index: i, item: e.items[i] };
  }
  return null;
}

/** Move a place to `toStop` at `toIndex` (index in the target stop, counted without the moved place). */
export function moveItem(days: Day[], itemId: string, toStop: string, toIndex: number): Day[] {
  const from = findItem(days, itemId);
  if (!from) return days;
  if (from.stop === toStop && from.index === toIndex) return days;
  const item = from.item;
  const without = days.map((d) => ({
    ...d, entries: d.entries.map((e) => (e.kind === "activity" && e.id === from.stop ? { ...e, items: e.items.filter((x) => x.id !== itemId) } : e)),
  }));
  // its map position was for the old day's city: look it up again where it now is (unless you placed it yourself)
  const toDay = days.find((d) => d.entries.some((e) => e.id === toStop));
  const moved: Item = toDay && toDay.id !== from.day && !item.geo?.fixed ? { ...item, geo: null } : item;
  return without.map((d) => ({
    ...d, entries: d.entries.map((e) => {
      if (e.kind !== "activity" || e.id !== toStop) return e;
      const items = e.items.slice();
      items.splice(Math.max(0, Math.min(toIndex, items.length)), 0, moved);
      return { ...e, items };
    }),
  }));
}

// a place under the pointer beats the stop it sits in; between places, the nearest one wins
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const items = hits.filter((h) => !String(h.id).startsWith(STOP));
  if (items.length) return items;
  if (hits.length) return hits;
  return closestCenter(args);
};

const ActiveCtx = createContext<string | null>(null);

export function PlaceDnd({ children }: { children: ReactNode }) {
  const { trip, setDays } = useTrip();
  const [active, setActive] = useState<{ id: string; text: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // touch: a short hold, so scrolling the page over a dot doesn't pick it up
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const target = (overId: string) => {
    if (overId.startsWith(STOP)) {
      const stop = overId.slice(STOP.length);
      const e = trip.days.flatMap((d) => d.entries).find((x) => x.id === stop);
      return e && e.kind === "activity" ? { stop, index: e.items.filter((x) => x.id !== active?.id).length } : null;
    }
    const at = findItem(trip.days, overId);
    return at ? { stop: at.stop, index: at.index } : null;
  };

  const onStart = (ev: DragStartEvent) => {
    const at = findItem(trip.days, String(ev.active.id));
    setActive({ id: String(ev.active.id), text: at?.item.text.trim() || "Place" });
  };
  // crossing into another stop moves the place there straight away, so the list opens a gap where it'll land
  const onOver = (ev: DragOverEvent) => {
    if (!ev.over) return;
    const id = String(ev.active.id), to = target(String(ev.over.id)), from = findItem(trip.days, id);
    if (!to || !from || to.stop === from.stop) return;
    setDays((ds) => moveItem(ds, id, to.stop, to.index));
  };
  const onEnd = (ev: DragEndEvent) => {
    setActive(null);
    if (!ev.over) return;
    const id = String(ev.active.id), to = target(String(ev.over.id)), from = findItem(trip.days, id);
    if (!to || !from) return;
    if (to.stop === from.stop && to.index !== from.index) setDays((ds) => moveItem(ds, id, to.stop, to.index));
  };

  return (
    <DndContext id="places" sensors={sensors} collisionDetection={collide} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => setActive(null)}
      accessibility={{ screenReaderInstructions: { draggable: "To move a place, press Space or Enter, use the arrow keys to move it, then press Space or Enter again to drop it. Press Escape to cancel." } }}>
      <ActiveCtx.Provider value={active?.id ?? null}>{children}</ActiveCtx.Provider>
      {/* drawn at the page level: inside the plan table it would be clipped */}
      {mounted && createPortal(
      <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }} zIndex={60}>
        {active && (
          <div className="inline-flex max-w-xs cursor-grabbing items-center gap-2 rounded-lg bg-surface px-3 py-1.5 text-[15px] font-medium shadow-lg ring-2 ring-accent">
            <GripVertical className="size-4 shrink-0 text-accent" aria-hidden /><span className="truncate">{active.text}</span>
          </div>
        )}
      </DragOverlay>, document.body)}
    </DndContext>
  );
}

/** A stop's list of places: a drop target (also when empty) holding sortable places. */
export function StopPlaces({ stopId, ids, children, className }: { stopId: string; ids: string[]; children: ReactNode; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: STOP + stopId });
  const dragging = useContext(ActiveCtx) != null;
  return (
    <SortableContext id={stopId} items={ids} strategy={verticalListSortingStrategy}>
      <ul ref={setNodeRef} className={cn(className, dragging && "min-h-7 rounded-md", dragging && isOver && ids.length === 0 && "bg-accent/10 ring-1 ring-dashed ring-accent/40")}>{children}</ul>
    </SortableContext>
  );
}

/** Makes one place row sortable; gives back the props for the row and its drag handle. */
export function useSortablePlace(id: string) {
  const s = useSortable({ id });
  const active = useContext(ActiveCtx);
  return {
    rowRef: s.setNodeRef,
    rowStyle: { transform: CSS.Translate.toString(s.transform), transition: s.transition },
    isDragging: s.isDragging || active === id,
    handleProps: { ...s.attributes, ...s.listeners },
  };
}
