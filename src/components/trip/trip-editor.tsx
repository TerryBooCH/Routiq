"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Check, ClipboardCopy, CloudOff, CopyPlus, Loader2, MapPin, MoreHorizontal, Printer, Trash2, UtensilsCrossed, ListChecks, CalendarDays, Share2, Wallet, Undo2, TriangleAlert,
} from "lucide-react";
import { ApiError, api, cn } from "@/lib/client/api";
import { merge3 } from "@/lib/merge";
import { removeOffline, saveOffline } from "@/lib/client/offline";
import { CostsTab } from "./costs";
import { type Day, type Extras, analyseDay, costs, fmtDuration, fmtMoney, fmtRange, liftFlights, stays, toHtmlTable, toPlainText, travelMinutes } from "@/lib/itinerary";
import { usePrefs } from "@/components/prefs";
import { TripContext, type TripState } from "./context";
import { ItineraryTab } from "./itinerary";
import { TodoTab } from "./todos";
import { ListsTab } from "./lists";
import { ShareDialog } from "./share";

/** A day in whichever itinerary view is showing (table row or day-by-day card). */
const dayEl = (n: number) => document.getElementById(`day-${n}`) ?? document.getElementById(`card-day-${n}`);

type SaveState = "saved" | "dirty" | "saving" | "error";
type Tab = "itinerary" | "costs" | "todo" | "lists";
const TABS: { id: Tab; label: string; short: string; icon: typeof CalendarDays }[] = [
  { id: "itinerary", label: "Itinerary", short: "Plan", icon: CalendarDays },
  { id: "costs", label: "Costs", short: "Costs", icon: Wallet },
  { id: "todo", label: "To-do", short: "To-do", icon: ListChecks },
  { id: "lists", label: "Food & lists", short: "Food", icon: UtensilsCrossed },
];

export function TripEditor({ id, initial, initialTab, initialUpdatedAt, fareLookup = false, shareToken = null }: { id: string; initial: TripState; initialTab: Tab; initialUpdatedAt: string; fareLookup?: boolean; shareToken?: string | null }) {
  const [shareOpen, setShareOpen] = useState(false);
  const router = useRouter();
  const { prefs } = usePrefs();
  const [trip, setTrip] = useState<TripState>(() => ({ ...initial, days: initial.days.length ? initial.days : [{ id: "d0", city: "", hotel: "", hotelGeo: null, notes: "", entries: [] }] }));
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ label: string; snapshot: TripState } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const lastClash = useRef(-1);

  const setTab = (t: Tab) => {
    setTabState(t);
    const u = new URL(location.href); if (t === "itinerary") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    history.replaceState(null, "", u);
  };

  /* ---------- autosave (versioned, so nothing typed during a save is lost) ----------
   * Every save says which version it started from (baseUpdatedAt). If the trip was saved from another
   * device in between, the server answers 409 with its version, and we merge both instead of overwriting. */
  const latest = useRef(trip); latest.current = trip;
  const version = useRef(0), savedVersion = useRef(0), inFlight = useRef(false), first = useRef(true);
  const base = useRef<{ updatedAt: string; data: TripState }>({ updatedAt: initialUpdatedAt, data: initial });
  const savedTitle = useRef(initial.title + initial.startDate + initial.days.length);
  const payload = () => ({ ...latest.current, title: latest.current.title.trim() || "Untitled trip" });

  const flush = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true; setSave("saving");
    let merges = 0;
    try {
      while (savedVersion.current < version.current) {
        const v = version.current;
        const sent = latest.current;
        try {
          const r = await api<{ updatedAt: string }>(`/api/plans/${id}`, { method: "PUT", body: { ...payload(), baseUpdatedAt: base.current.updatedAt } });
          base.current = { updatedAt: r.updatedAt, data: sent };
          savedVersion.current = v;
          saveOffline(id, sent, r.updatedAt);
        } catch (e) {
          const cur = e instanceof ApiError && e.status === 409 ? (e.body?.current as (TripState & { updatedAt: string }) | undefined) : undefined;
          if (!cur || merges++ >= 3) throw e;
          const theirs: TripState = { title: cur.title, startDate: cur.startDate, days: cur.days, extras: cur.extras };
          const { value, conflicts } = merge3(base.current.data, latest.current, theirs);
          base.current = { updatedAt: String(cur.updatedAt), data: theirs };
          latest.current = value; version.current += 1;
          first.current = true; setTrip(value); // shown at once; the loop saves it
          flash(conflicts ? `Merged with changes made on another device (${conflicts} field${conflicts > 1 ? "s" : ""} changed on both: kept yours)` : "Merged with changes made on another device");
        }
      }
      setSaveError(null); setSave("saved");
      const sig = latest.current.title + latest.current.startDate + latest.current.days.length;
      if (sig !== savedTitle.current) { savedTitle.current = sig; router.refresh(); } // sidebar shows title/dates
    } catch (e) {
      setSave("error"); setSaveError(e instanceof Error ? e.message : "Could not save");
    } finally { inFlight.current = false; }
  }, [id, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // back on this tab/device: pick up changes saved elsewhere (only when nothing here is waiting to save)
  useEffect(() => {
    saveOffline(id, initial, initialUpdatedAt);
    const check = async () => {
      if (document.visibilityState !== "visible" || inFlight.current || savedVersion.current < version.current) return;
      try {
        const cur = await api<TripState & { updatedAt: string }>(`/api/plans/${id}`);
        if (String(cur.updatedAt) === base.current.updatedAt || inFlight.current || savedVersion.current < version.current) return;
        const theirs: TripState = { title: cur.title, startDate: cur.startDate, days: cur.days, extras: cur.extras };
        base.current = { updatedAt: String(cur.updatedAt), data: theirs };
        first.current = true; setTrip(theirs);
        saveOffline(id, theirs, String(cur.updatedAt));
        flash("Updated with changes made on another device");
      } catch { /* offline: keep what we have */ }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    version.current += 1;
    if (!inFlight.current) setSave("dirty");
    const t = setTimeout(flush, 700);
    return () => clearTimeout(t);
  }, [trip, flush]);

  // older trips: move the flights out of day 1 / the last day into their own section (saved once)
  useEffect(() => {
    setTrip((t) => {
      if (t.extras.flights) return t;
      const { days, flights } = liftFlights(t.days, t.startDate);
      return { ...t, days, extras: { ...t.extras, flights } };
    });
  }, []);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (savedVersion.current >= version.current) return;
      fetch(`/api/plans/${id}`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload(), baseUpdatedAt: base.current.updatedAt }) }).catch(() => {});
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [id]);

  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const el = document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(pendingFocus.current)}"]`);
    pendingFocus.current = null;
    el?.focus();
  });

  const setDays = useCallback((fn: (d: Day[]) => Day[]) => setTrip((t) => ({ ...t, days: fn(t.days) })), []);
  const setExtras = useCallback((fn: (e: Extras) => Extras) => setTrip((t) => ({ ...t, extras: fn(t.extras) })), []);
  const cur = trip.extras.currency || prefs.currency;
  const goToDay = useCallback((i: number) => {
    setTab("itinerary");
    requestAnimationFrame(() => dayEl(i + 1)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Call right before removing something: remembers the trip as it is, and offers Undo for 10 seconds. */
  const withUndo = useCallback((label: string) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ label, snapshot: latest.current });
    undoTimer.current = setTimeout(() => setUndo(null), 10_000);
  }, []);
  const doUndo = useCallback(() => {
    setUndo((u) => { if (u) setTrip(u.snapshot); return null; });
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);
  useEffect(() => {
    if (!undo) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !el.closest("input, textarea, [contenteditable]")) { e.preventDefault(); doUndo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, doUndo]);
  const ctx = useMemo(() => ({
    trip, setDays, setExtras, setTrip, fmt: prefs.timeFormat, cur, showGaps: prefs.showGaps, defaultMode: prefs.defaultMode, fareLookup,
    focus: (k: string) => { pendingFocus.current = k; }, goToDay, withUndo,
  }), [trip, setDays, setExtras, prefs.timeFormat, prefs.showGaps, prefs.defaultMode, fareLookup, cur, goToDay, withUndo]);

  // jump to #day-N from links
  useEffect(() => {
    const m = /^#day-(\d+)$/.exec(location.hash);
    if (m) requestAnimationFrame(() => dayEl(Number(m[1]))?.scrollIntoView({ block: "start" }));
  }, []);

  /* ---------- derived ---------- */
  const st = stays(trip.days);
  const legs = trip.days.flatMap((d) => d.entries.filter((e) => e.kind === "travel"));
  const travelMin = legs.reduce((n, l) => n + (l.kind === "travel" ? travelMinutes(l) ?? 0 : 0), 0);
  const c = costs(trip.days);
  const openTodos = trip.extras.todos.filter((t) => !t.done && t.text.trim()).length;
  // timing clashes anywhere in the trip, so they can be found without scrolling through every day
  const clashDays = useMemo(() => trip.days.flatMap((d, i) => { const n = analyseDay(d.entries).filter((g) => g?.kind === "clash").length; return n ? [{ i, n }] : []; }), [trip.days]);
  const clashCount = clashDays.reduce((n, x) => n + x.n, 0);

  /* ---------- actions ---------- */
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2800); };
  async function copyForDocs() {
    const name = trip.title || "Itinerary";
    const html = toHtmlTable(name, trip.startDate, trip.days, prefs.timeFormat, cur, trip.extras.flights);
    const text = toPlainText(name, trip.startDate, trip.days, prefs.timeFormat, cur, trip.extras.flights);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
    } catch {
      const div = document.createElement("div");
      div.innerHTML = html; div.style.position = "fixed"; div.style.left = "-9999px";
      document.body.appendChild(div);
      const r = document.createRange(); r.selectNodeContents(div);
      const s = getSelection(); s?.removeAllRanges(); s?.addRange(r);
      document.execCommand("copy"); s?.removeAllRanges(); div.remove();
    }
    flash("Copied! Paste it into Google Docs and it becomes your 2-column table.");
  }
  function print() { setTab("itinerary"); setTimeout(() => window.print(), 50); }
  async function duplicate() {
    await flush();
    try { const r = await api<{ id: string }>(`/api/plans/${id}/duplicate`, { method: "POST" }); router.push(`/trips/${r.id}`); router.refresh(); }
    catch (e) { flash(e instanceof Error ? e.message : "Could not duplicate"); }
  }
  async function remove() {
    if (!confirm(`Delete "${trip.title}"? This can't be undone.`)) return;
    try { await api(`/api/plans/${id}`, { method: "DELETE" }); removeOffline(id); savedVersion.current = version.current; router.push("/trips"); router.refresh(); }
    catch (e) { flash(e instanceof Error ? e.message : "Could not delete"); }
  }

  return (
    <TripContext.Provider value={ctx}>
      <div className="page-enter mx-auto max-w-[1200px] px-5 pb-24 pt-5 sm:px-6 sm:pt-6">
        <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} tripId={id} initialToken={shareToken} />
        {/* header */}
        <div className="no-print mb-3 flex items-center gap-2">
          <Link href="/trips" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:bg-surface2 hover:text-ink" aria-label="Back to my trips"><ArrowLeft className="size-4" /><span className="hidden sm:inline">My trips</span></Link>
          <SaveBadge state={save} error={saveError} onRetry={flush} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button onClick={() => setShareOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface2 sm:px-3.5" title="Get a link others can open to see this trip">
              <Share2 className="size-4" /><span className="hidden sm:inline">Share</span>
            </button>
            <button onClick={copyForDocs} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:bg-surface2 sm:px-3.5" title="Copy as a table you can paste into Google Docs">
              <ClipboardCopy className="size-4" /><span className="hidden sm:inline">Copy for Google Docs</span><span className="sr-only sm:hidden">Copy for Google Docs</span>
            </button>
            <button onClick={print} className="hidden size-10 place-items-center rounded-xl border border-line bg-surface hover:bg-surface2 sm:grid" title="Print / save as PDF" aria-label="Print or save as PDF">
              <Printer className="size-4" />
            </button>
            <Menu items={[
              { label: "Print / save as PDF", icon: Printer, onClick: print },
              { label: "Make a copy", icon: CopyPlus, onClick: duplicate },
              { label: "Delete trip", icon: Trash2, onClick: remove, danger: true },
            ]} />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <input
            value={trip.title} onChange={(e) => setTrip((t) => ({ ...t, title: e.target.value }))} placeholder="Trip name" aria-label="Trip name" maxLength={200}
            className="cell-input min-w-0 flex-1 basis-72 font-display text-3xl sm:text-[38px]"
          />
          <div className="flex items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <span className="font-semibold text-muted">First day</span>
              <input type="date" value={trip.startDate ?? ""} onChange={(e) => setTrip((t) => ({ ...t, startDate: e.target.value || null }))} className="cell-input w-auto" aria-label="First day of trip" />
            </label>
            <label className="no-print flex items-center gap-2">
              <span className="font-semibold text-muted">Money</span>
              <input value={trip.extras.currency} placeholder={prefs.currency} onChange={(e) => setExtras((x) => ({ ...x, currency: e.target.value.slice(0, 6) }))} className="cell-input w-12 text-center" aria-label="Currency symbol" />
            </label>
          </div>
        </div>

        {/* summary strip */}
        <p className="no-print mt-2 text-[14px] sm:text-[15px] text-muted">
          {fmtRange(trip.startDate, trip.days.length) || "No dates yet"} · {trip.days.length} day{trip.days.length === 1 ? "" : "s"}
          {travelMin > 0 && <> · {fmtDuration(travelMin)} on the move</>}
          {c.total > 0 && <> · {fmtMoney(c.total, cur)} in entry prices</>}
          {clashCount > 0 && prefs.showGaps && <> · <button onClick={() => { const next = clashDays.find((x) => x.i > lastClash.current) ?? clashDays[0]; lastClash.current = next.i; goToDay(next.i); }}
            className="inline-flex items-center gap-1 rounded-md font-semibold text-bad hover:underline" title="Go to the next day with a timing clash">
            <TriangleAlert className="size-3.5" />{clashCount} timing clash{clashCount > 1 ? "es" : ""}{clashDays.length > 1 ? ` on ${clashDays.length} days` : ` on day ${clashDays[0].i + 1}`}</button></>}
        </p>
        {st.length > 0 && (
          <nav aria-label="Where you'll stay" className="no-scrollbar no-print -mx-5 mt-2 flex items-center gap-x-1.5 gap-y-1 overflow-x-auto px-5 text-sm sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {st.map((s, k) => (
              <span key={k} className="inline-flex shrink-0 items-center gap-1.5">
                {k > 0 && <ArrowRight className="size-3.5 text-muted" aria-hidden />}
                <button onClick={() => goToDay(s.from)} className="inline-flex items-center gap-1 rounded-lg px-1 py-0.5 font-semibold hover:bg-surface2" title={s.hotel ? `Staying at ${s.hotel}` : undefined}>
                  <MapPin className="size-3.5 text-sage" />{s.city || "?"}<span className="font-normal text-muted">{s.nights} night{s.nights > 1 ? "s" : ""}</span>
                </button>
              </span>
            ))}
          </nav>
        )}

        {/* tabs */}
        <div className="no-print sticky top-14 z-20 -mx-5 mt-4 border-b border-line bg-bg/90 px-5 backdrop-blur sm:-mx-6 sm:px-6 md:top-0">
          <div role="tablist" aria-label="Trip sections" className="grid grid-cols-4 lg:flex lg:gap-1">
            {TABS.map((t) => {
              const badge = t.id === "todo" ? (openTodos ? String(openTodos) : "") : t.id === "lists" ? (trip.extras.lists.length ? String(trip.extras.lists.length) : "") : "";
              return (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                  aria-label={t.label}
                  className={cn("relative flex min-w-0 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold transition lg:h-12 lg:flex-row lg:gap-2 lg:px-3.5 lg:py-0 lg:text-[15px]", tab === t.id ? "text-ink" : "text-muted hover:text-ink")}>
                  <span className="relative">
                    <t.icon className={cn("size-[18px]", tab === t.id && "text-accent")} />
                    {badge && <span className="absolute -right-3 -top-1.5 rounded-full bg-surface2 px-1 text-[10px] font-bold leading-4 text-muted lg:hidden">{badge}</span>}
                  </span>
                  <span className="max-w-full truncate lg:hidden">{t.short}</span>
                  <span className="hidden lg:inline">{t.label}</span>
                  {badge && <span className="hidden text-xs font-semibold text-muted lg:inline">{badge}</span>}
                  {tab === t.id && <span className="absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-accent" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5">
          {tab === "itinerary" && <ItineraryTab />}
          {tab === "costs" && <CostsTab />}
          {tab === "todo" && <TodoTab />}
          {tab === "lists" && <ListsTab />}
        </div>

        {undo ? (
          <div role="status" className="no-print fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit max-w-[90vw] items-center gap-3 rounded-xl bg-ink py-2 pl-4 pr-2 text-sm text-bg shadow-lg">
            <span>Removed {undo.label}</span>
            <button onClick={doUndo} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-bg/15 px-3 font-semibold hover:bg-bg/25"><Undo2 className="size-4" />Undo</button>
          </div>
        ) : toast && (
          <div role="status" className="no-print fixed inset-x-0 bottom-6 z-50 mx-auto w-fit max-w-[90vw] rounded-xl bg-ink px-4 py-2.5 text-sm text-bg shadow-lg">{toast}</div>
        )}
      </div>
    </TripContext.Provider>
  );
}

function SaveBadge({ state, error, onRetry }: { state: SaveState; error: string | null; onRetry: () => void }) {
  if (state === "error") return (
    <button onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-bad/10 px-2.5 py-1 text-xs text-bad" title={error ?? ""}>
      <CloudOff className="size-3.5" />Not saved<span className="hidden sm:inline">. Tap to retry</span>
    </button>
  );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
      {state === "saved" ? <><Check className="size-3.5 text-good" /><span className="hidden sm:inline">All changes saved</span><span className="sm:hidden">Saved</span></> : <><Loader2 className="size-3.5 animate-spin" />Saving…</>}
    </span>
  );
}

export function Menu({ items, label = "More", align = "right", trigger }: {
  items: { label: string; icon: typeof Trash2; onClick: () => void; danger?: boolean; disabled?: boolean }[]; label?: string; align?: "left" | "right"; trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={label} aria-expanded={open} title={label}
        className={trigger ? "" : "grid size-9 place-items-center rounded-lg border border-line bg-surface text-muted hover:bg-surface2 hover:text-ink"}>
        {trigger ?? <MoreHorizontal className="size-4" />}
      </button>
      {open && (
        <div className={cn("absolute top-full z-30 mt-1 w-52 rounded-xl border border-line bg-surface p-1 shadow-xl", align === "right" ? "right-0" : "left-0")} role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}
              className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface2 disabled:opacity-40 disabled:hover:bg-transparent", it.danger && "text-bad")}>
              <it.icon className="size-4" />{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
