"use client";
import { Plus, Trash2, UtensilsCrossed, X } from "lucide-react";
import { cn } from "@/lib/client/api";
import { type List, baseCity, uid } from "@/lib/itinerary";
import { Check, IconBtn, cell } from "@/components/fields";
import { useTrip } from "./context";

export function ListsTab() {
  const { trip, setExtras, focus, withUndo } = useTrip();
  const lists = trip.extras.lists;
  const cities = [...new Set(trip.days.map((d) => baseCity(d.city)).filter(Boolean))];
  const missing = cities.filter((c) => !lists.some((l) => l.title.trim().toLowerCase() === c.toLowerCase()));

  const setList = (id: string, fn: (l: List) => List) => setExtras((x) => ({ ...x, lists: x.lists.map((l) => (l.id === id ? fn(l) : l)) }));
  const addList = (title = "") => {
    const l: List = { id: uid(), title, items: [{ id: uid(), text: "", done: false }] };
    setExtras((x) => ({ ...x, lists: [...x.lists, l] }));
    focus(title ? `li-${l.items[0].id}` : `lt-${l.id}`);
  };
  const addForCities = () => setExtras((x) => ({ ...x, lists: [...x.lists, ...missing.map((c) => ({ id: uid(), title: c, items: [] }))] }));
  const removeList = (l: List) => {
    withUndo(`the list “${l.title || "Untitled"}”`);
    setExtras((x) => ({ ...x, lists: x.lists.filter((y) => y.id !== l.id) }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg">Food &amp; lists</h2>
          <p className="text-sm text-muted">What to eat in each city, things to buy, what to pack. Tick them off as you go.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {missing.length > 0 && (
            <button onClick={addForCities} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface2">
              <UtensilsCrossed className="size-4" />Add a list per city ({missing.length})
            </button>
          )}
          <button onClick={() => addList()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-medium text-accentink hover:brightness-110"><Plus className="size-4" />New list</button>
        </div>
      </div>

      {lists.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">No lists yet.</div>
      ) : (
        <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4">
          {lists.map((l) => {
            const done = l.items.filter((i) => i.done && i.text.trim()).length;
            const total = l.items.filter((i) => i.text.trim()).length;
            const addItem = (after: number) => setList(l.id, (x) => {
              const it = { id: uid(), text: "", done: false }; focus(`li-${it.id}`);
              const items = x.items.slice(); items.splice(after + 1, 0, it); return { ...x, items };
            });
            return (
              <section key={l.id} className="group/list break-inside-avoid rounded-2xl border border-line bg-surface p-4 shadow-card">
                <div className="mb-2 flex items-center gap-2">
                  <input data-focus={`lt-${l.id}`} value={l.title} onChange={(e) => setList(l.id, (x) => ({ ...x, title: e.target.value }))} placeholder="List name" maxLength={120} aria-label="List name"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (l.items[0]) document.querySelector<HTMLElement>(`[data-focus="li-${l.items[0].id}"]`)?.focus(); else addItem(-1); } }}
                    className={cn(cell, "flex-1 text-base font-semibold")} />
                  {total > 0 && <span className="shrink-0 text-xs text-muted">{done}/{total}</span>}
                  <IconBtn label="Delete list" onClick={() => removeList(l)} danger className="sm:opacity-0 sm:group-hover/list:opacity-100 sm:focus:opacity-100"><Trash2 className="size-3.5" /></IconBtn>
                </div>
                <ul className="space-y-0.5">
                  {l.items.map((it, idx) => (
                    <li key={it.id} className="group/li flex items-center gap-2">
                      <Check checked={it.done} onChange={(v) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, done: v } : y)) }))} label={it.done ? "Untick" : "Tick"} />
                      <input data-focus={`li-${it.id}`} value={it.text} maxLength={300} aria-label="List item"
                        onChange={(e) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, text: e.target.value } : y)) }))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addItem(idx); }
                          if (e.key === "Backspace" && !it.text) {
                            e.preventDefault();
                            const prev = l.items[idx - 1]; focus(prev ? `li-${prev.id}` : `lt-${l.id}`);
                            setList(l.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }));
                          }
                        }}
                        className={cn(cell, "flex-1 text-sm", it.done && "text-muted line-through")} />
                      <IconBtn label="Remove item" onClick={() => { if (it.text.trim()) withUndo(`“${it.text.trim()}”`); setList(l.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) })); }} className="opacity-0 group-hover/li:opacity-100 focus:opacity-100"><X className="size-3.5" /></IconBtn>
                    </li>
                  ))}
                </ul>
                <button onClick={() => addItem(l.items.length - 1)} className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface2 hover:text-ink"><Plus className="size-3" />Add item</button>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
