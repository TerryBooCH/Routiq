"use client";
import { useMemo, useState } from "react";
import { ChevronDown, ExternalLink, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/client/api";
import { type Todo, daysBetween, fmtMoney, todayLocal, uid } from "@/lib/itinerary";
import { Check, IconBtn, MoneyField, cell } from "@/components/fields";
import { useTrip } from "./context";

export function TodoTab() {
  const { trip, setExtras, cur, focus, withUndo } = useTrip();
  const [draft, setDraft] = useState("");
  const [showDone, setShowDone] = useState(false);
  const today = useMemo(() => todayLocal(), []);
  const todos = trip.extras.todos;

  const set = (id: string, p: Partial<Todo>) => setExtras((x) => ({ ...x, todos: x.todos.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
  const remove = (id: string) => { const t = trip.extras.todos.find((x) => x.id === id); if (t?.text.trim()) withUndo(`“${t.text.trim()}”`); setExtras((x) => ({ ...x, todos: x.todos.filter((t) => t.id !== id) })); };
  const add = () => {
    const text = draft.trim(); if (!text) return;
    setExtras((x) => ({ ...x, todos: [...x.todos, { id: uid(), text, done: false, due: "", link: "", cost: null }] }));
    setDraft(""); focus("todo-new");
  };

  const open = todos.filter((t) => !t.done).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  const done = todos.filter((t) => t.done);
  const cost = todos.reduce((n, t) => n + (t.cost ?? 0), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg">To-do &amp; bookings</h2>
          <p className="text-sm text-muted">{done.length} of {todos.length} done{cost > 0 && <> · {fmtMoney(cost, cur)} total</>}</p>
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
        <input data-focus="todo-new" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a to-do, e.g. “Book Nagoya → Takayama bus”" maxLength={300}
          className="h-11 flex-1 rounded-xl border border-line bg-surface px-3.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" aria-label="New to-do" />
        <button type="submit" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-medium text-accentink hover:brightness-110"><Plus className="size-4" />Add</button>
      </form>

      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        {open.length === 0 && <li className="p-6 text-center text-sm text-muted">Nothing left to do. Nice work!</li>}
        {open.map((t) => <TodoRow key={t.id} t={t} today={today} cur={cur} set={(p) => set(t.id, p)} remove={() => remove(t.id)} />)}
      </ul>

      {done.length > 0 && (
        <div>
          <button onClick={() => setShowDone((s) => !s)} className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink">
            <ChevronDown className={cn("size-4 transition", showDone && "rotate-180")} />Done ({done.length})
          </button>
          {showDone && (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface opacity-80">
              {done.map((t) => <TodoRow key={t.id} t={t} today={today} cur={cur} set={(p) => set(t.id, p)} remove={() => remove(t.id)} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function TodoRow({ t, today, cur, set, remove }: { t: Todo; today: string; cur: string; set: (p: Partial<Todo>) => void; remove: () => void }) {
  const due = t.due && !t.done ? daysBetween(today, t.due) : null;
  const okLink = /^https?:\/\//i.test(t.link);
  // empty date / price / link fields stay out of the way until you hover or tap into the row
  const quiet = (filled: boolean) => (filled ? "inline-flex" : "hidden group-focus-within:inline-flex sm:inline-flex sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100");
  return (
    <li className="group flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5">
      <Check checked={t.done} onChange={(v) => set({ done: v })} label={t.done ? "Mark not done" : "Mark done"} />
      <input value={t.text} onChange={(e) => set({ text: e.target.value })} maxLength={300} aria-label="To-do"
        className={cn(cell, "min-w-0 flex-1 basis-40 text-sm", t.done && "text-muted line-through")} />
      <div className="ml-7 flex flex-wrap items-center gap-1.5 empty:hidden sm:ml-0">
        <label className={cn(quiet(!!t.due), "items-center gap-1 rounded-lg px-1 text-xs", due != null && due < 0 ? "font-semibold text-bad" : due != null && due <= 7 ? "font-semibold text-warn" : "text-muted")}>
          <span>{due == null ? "Due" : due < 0 ? `${-due}d late` : due === 0 ? "Today" : due > 60 ? `In ${Math.round(due / 30)} months` : `In ${due}d`}</span>
          <input type="date" value={t.due} onChange={(e) => set({ due: e.target.value })} aria-label="Due date" className={cn(cell, "w-auto text-xs")} />
        </label>
        <span className={quiet(t.cost != null)}><MoneyField value={t.cost} onChange={(v) => set({ cost: v })} currency={cur} className="text-xs" label="Cost" /></span>
        <span className={cn(quiet(!!t.link), "items-center")}>
          <input value={t.link} onChange={(e) => set({ link: e.target.value.trim() })} placeholder="booking link" maxLength={2000} aria-label="Link" className={cn(cell, "w-28 text-xs", t.link && !okLink && "!border-bad")} />
          {okLink && <a href={t.link} target="_blank" rel="noreferrer" className="grid size-7 place-items-center rounded-md text-accent hover:bg-accent/10" aria-label="Open link" title="Open link"><ExternalLink className="size-3.5" /></a>}
        </span>
        <span className={quiet(false)}><IconBtn label="Delete to-do" onClick={remove} danger><Trash2 className="size-3.5" /></IconBtn></span>
      </div>
    </li>
  );
}
