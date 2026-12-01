"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, BedDouble, Check, ClipboardCopy, CloudOff, CopyPlus, Loader2, MoreHorizontal, Plus, Printer, SortAsc, StickyNote, Trash2,
} from "lucide-react";
import { api, cn } from "@/lib/client/api";
import {
  type Activity, type Day, type Entry, type Travel, type TravelMode,
  MODE_ICON, MODE_LABEL, TRAVEL_MODES, dayDate, entryEnd, fmtDay, fmtDuration, lastPlace, newActivity, newDay, newTravel,
  nextStart, parseTime, sortByTime, toHtmlTable, toPlainText, uid,
} from "@/lib/itinerary";

type Plan = { id: string; title: string; startDate: string | null; days: Day[] };
type SaveState = "saved" | "dirty" | "saving" | "error";

const move = <T,>(arr: T[], from: number, to: number) => {
  if (to < 0 || to >= arr.length) return arr;
  const a = arr.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
};

/* ------------------------------------------------------------------ */

export function Editor({ initial }: { initial: Plan }) {
  const [title, setTitle] = useState(initial.title);
  const [startDate, setStartDate] = useState<string | null>(initial.startDate);
  const [days, setDays] = useState<Day[]>(initial.days.length ? initial.days : [newDay()]);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const focusId = useRef<string | null>(null);

  /* ---------- autosave ---------- */
  const latest = useRef({ title, startDate, days });
  latest.current = { title, startDate, days };
  const version = useRef(0);      // bumped on every edit
  const savedVersion = useRef(0); // last version the server has
  const inFlight = useRef(false);
  const first = useRef(true);

  const payload = () => ({ title: latest.current.title.trim() || "Untitled trip", startDate: latest.current.startDate || null, days: latest.current.days });

  const flush = useCallback(async () => {
    if (inFlight.current) return; // the running save loops until it has caught up
    inFlight.current = true; setSave("saving");
    try {
      while (savedVersion.current < version.current) {
        const v = version.current;
        await api(`/api/plans/${initial.id}`, { method: "PUT", body: payload() });
        savedVersion.current = v;
      }
      setSaveError(null); setSave("saved");
    } catch (e) {
      setSave("error"); setSaveError(e instanceof Error ? e.message : "Could not save");
    } finally { inFlight.current = false; }
  }, [initial.id]);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    version.current += 1;
    if (!inFlight.current) setSave("dirty");
    const t = setTimeout(flush, 700);
    return () => clearTimeout(t);
  }, [title, startDate, days, flush]);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (savedVersion.current >= version.current) return;
      // best effort: send the save even as the page closes, and ask the browser to warn.
      fetch(`/api/plans/${initial.id}`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload()) }).catch(() => {});
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [initial.id]);

  /* ---------- focus newly added rows ---------- */
  useLayoutEffect(() => {
    if (!focusId.current) return;
    const el = document.querySelector<HTMLElement>(`[data-focus="${focusId.current}"]`);
    focusId.current = null;
    el?.focus();
  });

  /* ---------- mutations ---------- */
  const setDay = (i: number, fn: (d: Day) => Day) => setDays((ds) => ds.map((d, j) => (j === i ? fn(d) : d)));
  const setEntry = (di: number, ei: number, patch: Partial<Activity> | Partial<Travel>) =>
    setDay(di, (d) => ({ ...d, entries: d.entries.map((e, j) => (j === ei ? ({ ...e, ...patch } as Entry) : e)) }));

  const addEntry = (di: number, kind: "activity" | "travel", after?: number) => {
    setDay(di, (d) => {
      const at = after ?? d.entries.length - 1;
      const prev = d.entries[at];
      const e = kind === "activity" ? newActivity(nextStart(prev)) : newTravel(nextStart(prev), lastPlace(prev) || (at < 0 ? d.hotel : ""));
      focusId.current = e.id;
      const entries = d.entries.slice(); entries.splice(at + 1, 0, e);
      return { ...d, entries };
    });
  };
  const removeEntry = (di: number, ei: number) => setDay(di, (d) => ({ ...d, entries: d.entries.filter((_, j) => j !== ei) }));
  const moveEntry = (di: number, ei: number, to: number) => setDay(di, (d) => ({ ...d, entries: move(d.entries, ei, to) }));

  const addDay = (after = days.length - 1) => setDays((ds) => {
    const prev = ds[after];
    const d = newDay(prev?.city ?? "", prev?.hotel ?? "");
    focusId.current = `city-${d.id}`;
    const a = ds.slice(); a.splice(after + 1, 0, d); return a;
  });
  const duplicateDay = (i: number) => setDays((ds) => {
    const src = ds[i];
    const copy: Day = { ...src, id: uid(), entries: src.entries.map((e) => ({ ...e, id: uid() })) };
    const a = ds.slice(); a.splice(i + 1, 0, copy); return a;
  });
  const removeDay = (i: number) => {
    const d = days[i];
    if ((d.entries.length || d.city || d.hotel || d.notes) && !confirm(`Delete Day ${i + 1}${d.city ? ` (${d.city})` : ""} and everything planned on it?`)) return;
    setDays((ds) => ds.filter((_, j) => j !== i));
  };

  /* ---------- export ---------- */
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); };
  async function copyForDocs() {
    const html = toHtmlTable(title || "Itinerary", startDate, days);
    const text = toPlainText(title || "Itinerary", startDate, days);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
    } catch {
      // Fallback for browsers without ClipboardItem: copy a rendered selection.
      const div = document.createElement("div");
      div.innerHTML = html; div.style.position = "fixed"; div.style.left = "-9999px";
      document.body.appendChild(div);
      const r = document.createRange(); r.selectNodeContents(div);
      const s = getSelection(); s?.removeAllRanges(); s?.addRange(r);
      document.execCommand("copy"); s?.removeAllRanges(); div.remove();
    }
    flash("Copied — paste into Google Docs and it becomes a 2-column table");
  }

  /* ---------- render ---------- */
  return (
    <div className="page-enter">
      {/* top bar */}
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link href="/" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted hover:bg-surface2 hover:text-ink"><ArrowLeft className="size-4" />All trips</Link>
        <SaveBadge state={save} error={saveError} onRetry={flush} />
        <div className="ml-auto flex gap-2">
          <button onClick={copyForDocs} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-surface2" title="Copy as a table you can paste into Google Docs">
            <ClipboardCopy className="size-4" /><span>Copy for Google Docs</span>
          </button>
          <button onClick={() => window.print()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-surface2" title="Print or save as PDF">
            <Printer className="size-4" /><span className="hidden sm:inline">Print / PDF</span>
          </button>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-2">
        <input
          value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Trip name" aria-label="Trip name" maxLength={200}
          className="cell-input min-w-0 flex-1 basis-80 text-3xl font-bold tracking-tight"
        />
        <label className="flex items-center gap-2 text-sm text-muted">
          <span className="no-print">First day</span>
          <input type="date" value={startDate ?? ""} onChange={(e) => setStartDate(e.target.value || null)} className="cell-input w-auto text-ink" aria-label="First day of trip" />
        </label>
      </div>

      {/* the table */}
      <div className="print-table overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="hidden border-b border-line bg-surface2/60 text-xs font-medium uppercase tracking-wide text-muted md:grid md:grid-cols-[minmax(220px,28%)_1fr]">
          <div className="border-r border-line px-4 py-2.5">Date · City · Stay</div>
          <div className="px-4 py-2.5">Itinerary</div>
        </div>

        {days.map((d, i) => (
          <DayRow
            key={d.id} day={d} index={i} count={days.length} date={fmtDay(dayDate(startDate, i))}
            onDay={(patch) => setDay(i, (x) => ({ ...x, ...patch }))}
            onEntry={(ei, patch) => setEntry(i, ei, patch)}
            onAdd={(kind, after) => addEntry(i, kind, after)}
            onRemove={(ei) => removeEntry(i, ei)}
            onMove={(ei, to) => moveEntry(i, ei, to)}
            onSort={() => setDay(i, (x) => ({ ...x, entries: sortByTime(x.entries) }))}
            onMoveDay={(to) => setDays((ds) => move(ds, i, to))}
            onInsertDay={() => addDay(i)}
            onDuplicateDay={() => duplicateDay(i)}
            onRemoveDay={() => removeDay(i)}
          />
        ))}

        <button onClick={() => addDay()} className="no-print flex w-full items-center justify-center gap-2 py-3.5 text-sm font-medium text-accent hover:bg-surface2/60">
          <Plus className="size-4" />Add day
        </button>
      </div>

      {toast && (
        <div role="status" className="no-print fixed inset-x-0 bottom-6 z-30 mx-auto w-fit max-w-[90vw] rounded-xl bg-navy px-4 py-2.5 text-sm text-white shadow-lg dark:bg-surface2 dark:text-ink">
          {toast}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SaveBadge({ state, error, onRetry }: { state: SaveState; error: string | null; onRetry: () => void }) {
  if (state === "error") return (
    <button onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-bad/10 px-2.5 py-1 text-xs text-bad" title={error ?? ""}>
      <CloudOff className="size-3.5" />Not saved — retry
    </button>
  );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
      {state === "saved" ? <><Check className="size-3.5 text-good" />Saved</> : <><Loader2 className="size-3.5 animate-spin" />Saving…</>}
    </span>
  );
}

type DayRowProps = {
  day: Day; index: number; count: number; date: string;
  onDay: (p: Partial<Day>) => void;
  onEntry: (ei: number, p: Partial<Activity> | Partial<Travel>) => void;
  onAdd: (kind: "activity" | "travel", after?: number) => void;
  onRemove: (ei: number) => void;
  onMove: (ei: number, to: number) => void;
  onSort: () => void;
  onMoveDay: (to: number) => void;
  onInsertDay: () => void;
  onDuplicateDay: () => void;
  onRemoveDay: () => void;
};

function DayRow(p: DayRowProps) {
  const { day: d, index: i } = p;
  const sorted = sortByTime(d.entries).every((e, k) => e === d.entries[k]);
  return (
    <section className="print-row grid border-b border-line md:grid-cols-[minmax(220px,28%)_1fr]" aria-label={`Day ${i + 1}`}>
      {/* LEFT: date, city, hotel */}
      <div className="space-y-1.5 border-line bg-surface2/30 px-4 py-4 md:border-r">
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-accent">Day {i + 1}</div>
            {p.date && <div className="text-sm font-medium">{p.date}</div>}
          </div>
          <DayMenu {...p} />
        </div>
        <input
          data-focus={`city-${d.id}`} value={d.city} onChange={(e) => p.onDay({ city: e.target.value })}
          placeholder="City" aria-label={`Day ${i + 1} city`} maxLength={200}
          className="cell-input text-lg font-semibold"
        />
        <div className="flex items-start gap-1.5">
          <BedDouble className="mt-1 size-4 shrink-0 text-muted" aria-hidden />
          <AutoText value={d.hotel} onChange={(v) => p.onDay({ hotel: v })} placeholder="Hotel for the night" label={`Day ${i + 1} hotel`} maxLength={300} className="text-sm" />
        </div>
        <AutoText value={d.notes} onChange={(v) => p.onDay({ notes: v })} placeholder="Day notes" label={`Day ${i + 1} notes`} maxLength={2000} className={cn("text-xs italic text-muted", !d.notes && "no-print")} />
      </div>

      {/* RIGHT: hour by hour */}
      <div className="min-w-0 px-2 py-3 sm:px-3">
        {d.entries.length === 0 && <p className="no-print px-2 py-1.5 text-sm text-muted">Nothing planned yet.</p>}
        <ol className="space-y-0.5">
          {d.entries.map((e, ei) => (
            <EntryRow
              key={e.id} entry={e} first={ei === 0} last={ei === d.entries.length - 1}
              onChange={(patch) => p.onEntry(ei, patch)}
              onRemove={() => p.onRemove(ei)}
              onUp={() => p.onMove(ei, ei - 1)} onDown={() => p.onMove(ei, ei + 1)}
              onEnter={() => p.onAdd("activity", ei)}
            />
          ))}
        </ol>
        <div className="no-print mt-2 flex flex-wrap gap-1 px-1">
          <button onClick={() => p.onAdd("activity")} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-accent hover:bg-accent/10"><Plus className="size-3.5" />Activity</button>
          <button onClick={() => p.onAdd("travel")} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-muted hover:bg-surface2 hover:text-ink"><Plus className="size-3.5" />Travel</button>
          {!sorted && <button onClick={p.onSort} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-warn hover:bg-warn/10"><SortAsc className="size-3.5" />Sort by time</button>}
        </div>
      </div>
    </section>
  );
}

function DayMenu(p: DayRowProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const item = "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface2 disabled:opacity-40 disabled:hover:bg-transparent";
  const run = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div ref={ref} className="no-print relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`Day ${p.index + 1} options`} aria-expanded={open} className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink">
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div className="absolute left-0 top-8 z-10 w-48 rounded-xl border border-line bg-surface p-1 shadow-card">
          <button className={item} disabled={p.index === 0} onClick={run(() => p.onMoveDay(p.index - 1))}><ArrowUp className="size-4" />Move day up</button>
          <button className={item} disabled={p.index === p.count - 1} onClick={run(() => p.onMoveDay(p.index + 1))}><ArrowDown className="size-4" />Move day down</button>
          <button className={item} onClick={run(p.onInsertDay)}><Plus className="size-4" />Insert day after</button>
          <button className={item} onClick={run(p.onDuplicateDay)}><CopyPlus className="size-4" />Duplicate day</button>
          <button className={cn(item, "text-bad")} disabled={p.count <= 1} onClick={run(p.onRemoveDay)}><Trash2 className="size-4" />Delete day</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

type EntryRowProps = {
  entry: Entry; first: boolean; last: boolean;
  onChange: (p: Partial<Activity> | Partial<Travel>) => void;
  onRemove: () => void; onUp: () => void; onDown: () => void; onEnter: () => void;
};

function EntryRow({ entry: e, first, last, onChange, onRemove, onUp, onDown, onEnter }: EntryRowProps) {
  const isTravel = e.kind === "travel";
  const end = entryEnd(e);
  const [noteOpen, setNoteOpen] = useState(false);
  const showNote = noteOpen || !!e.notes;
  return (
    <li className={cn("group/entry relative grid grid-cols-[1fr_auto] items-start gap-x-2 gap-y-0.5 rounded-lg px-2 py-1.5 sm:grid-cols-[auto_1fr_auto]", isTravel ? "bg-surface2/50 text-[13px]" : "")}>
      {/* time (mobile: first line, next to the actions) */}
      <div className="order-1 flex items-center gap-0.5 pt-px text-sm tabular-nums">
        <TimeField value={e.time} onChange={(v) => onChange({ time: v })} label="Start time" className={cn(isTravel && "text-muted")} />
        {e.kind === "activity" ? (
          <>
            <span className="text-muted">–</span>
            <TimeField value={e.endTime} onChange={(v) => onChange({ endTime: v })} label="End time" className="text-muted" />
          </>
        ) : <span className="w-[4.1rem]" />}
      </div>

      {/* content (mobile: full-width second line) */}
      <div className="order-3 col-span-2 min-w-0 sm:order-2 sm:col-span-1">
        {e.kind === "activity" ? (
          <input
            data-focus={e.id} value={e.title} onChange={(ev) => onChange({ title: ev.target.value })} maxLength={300}
            onKeyDown={(ev) => { if (ev.key === "Enter" && !ev.nativeEvent.isComposing) { ev.preventDefault(); onEnter(); } }}
            placeholder="Where / what" aria-label="Activity" className="cell-input font-medium"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted">
            <select value={e.mode} onChange={(ev) => onChange({ mode: ev.target.value as TravelMode })} aria-label="Travel mode" className="cell-input w-auto cursor-pointer appearance-none pr-1">
              {TRAVEL_MODES.map((m) => <option key={m} value={m}>{MODE_ICON[m]} {MODE_LABEL[m]}</option>)}
            </select>
            <AutoWidth data-focus={e.id} value={e.from} onChange={(v) => onChange({ from: v })} placeholder="from" label="From" />
            <span aria-hidden>→</span>
            <AutoWidth value={e.to} onChange={(v) => onChange({ to: v })} placeholder="to" label="To" />
            <span aria-hidden>·</span>
            <span className="inline-flex items-center">
              <input
                type="number" inputMode="numeric" min={0} max={2880} value={e.minutes ?? ""} aria-label="Travel time in minutes"
                onChange={(ev) => onChange({ minutes: ev.target.value === "" ? null : Math.max(0, Math.min(2880, Math.round(Number(ev.target.value)))) })}
                placeholder="–" className="cell-input w-14 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="ml-1">min</span>
            </span>
            {e.minutes != null && e.minutes >= 60 && <span>({fmtDuration(e.minutes)})</span>}
            {end && <span className="text-xs">· arrive {end}</span>}
          </div>
        )}
        {showNote && (
          <AutoText
            value={e.notes} onChange={(v) => onChange({ notes: v })} placeholder="Notes" label="Notes" maxLength={2000} autoFocus={noteOpen && !e.notes}
            onBlur={() => setNoteOpen(false)} className="text-xs text-muted"
          />
        )}
      </div>

      {/* actions */}
      <div className="no-print order-2 flex justify-end gap-0.5 sm:order-3 sm:opacity-0 sm:transition sm:group-focus-within/entry:opacity-100 sm:group-hover/entry:opacity-100">
        {!showNote && <IconBtn label="Add note" onClick={() => setNoteOpen(true)}><StickyNote className="size-3.5" /></IconBtn>}
        <IconBtn label="Move up" disabled={first} onClick={onUp}><ArrowUp className="size-3.5" /></IconBtn>
        <IconBtn label="Move down" disabled={last} onClick={onDown}><ArrowDown className="size-3.5" /></IconBtn>
        <IconBtn label="Delete" onClick={onRemove} danger><Trash2 className="size-3.5" /></IconBtn>
      </div>
    </li>
  );
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
      className={cn("grid size-7 place-items-center rounded-md text-muted disabled:opacity-30", danger ? "hover:bg-bad/10 hover:text-bad" : "hover:bg-surface2 hover:text-ink")}>
      {children}
    </button>
  );
}

/** Typed time ("930", "2pm", "14:30") normalised to HH:MM when you leave the field. */
function TimeField({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  const [bad, setBad] = useState(false);
  // Follow outside changes, but never overwrite what the user is in the middle of typing.
  useEffect(() => { if (document.activeElement !== ref.current) { setDraft(value); setBad(false); } }, [value]);
  const type = (v: string) => {
    setDraft(v); setBad(false);
    const t = parseTime(v);
    if (t != null && t !== value) onChange(t); // save as you type, so nothing is lost if the tab closes
  };
  const commit = () => {
    const t = parseTime(draft);
    if (t == null) { setBad(true); return; }
    setDraft(t);
    if (t !== value) onChange(t);
  };
  return (
    <input
      ref={ref} value={draft} onChange={(e) => type(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      placeholder={label === "End time" ? "end" : "time"} aria-label={label} aria-invalid={bad || undefined} maxLength={8} autoComplete="off"
      title={bad ? "Type a time like 9:30, 930 or 2pm" : undefined}
      className={cn("cell-input w-[3.6rem] text-center tabular-nums", bad && "!border-bad", className)}
    />
  );
}

/** Textarea that grows with its content (also on browsers without `field-sizing`). */
function AutoText({ value, onChange, placeholder, label, className, maxLength, autoFocus, onBlur }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; className?: string; maxLength?: number; autoFocus?: boolean; onBlur?: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} maxLength={maxLength} autoFocus={autoFocus} onBlur={onBlur} className={cn("cell-input block", className)} />;
}

/** Input whose width follows its text, so "Shinjuku → Asakusa" reads like a sentence. */
function AutoWidth({ value, onChange, placeholder, label, ...rest }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; "data-focus"?: string }) {
  return (
    <input
      {...rest} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} maxLength={200}
      style={{ width: `calc(${Math.max(3, Math.min(40, (value || placeholder).length))}ch + 14px)` }}
      className="cell-input max-w-full text-ink"
    />
  );
}
