"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/client/api";
import { fmtDuration, fmtMoney, fmtTime, parseDuration, parseMoney, parseTime, type TimeFormat } from "@/lib/itinerary";

/** Shared look for inline, borderless "document" inputs. */
export const cell = "cell-input";

/** Time typed loosely ("930", "2pm", "14:30"), stored as HH:MM, shown in the user's 12h/24h format. */
export function TimeField({ value, onChange, label, format, placeholder, className, suggested }: {
  value: string; onChange: (v: string) => void; label: string; format: TimeFormat; placeholder?: string; className?: string;
  /** shown greyed when empty (e.g. a computed arrival) */ suggested?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const shown = (v: string) => fmtTime(v, format);
  const [draft, setDraft] = useState(shown(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { if (document.activeElement !== ref.current) { setDraft(shown(value)); setBad(false); } }, [value, format]); // eslint-disable-line react-hooks/exhaustive-deps
  const type = (v: string) => {
    setDraft(v); setBad(false);
    const t = parseTime(v);
    if (t != null && t !== value) onChange(t); // save as you type
  };
  const commit = () => {
    const t = parseTime(draft);
    if (t == null) { setBad(true); return; }
    setDraft(shown(t));
    if (t !== value) onChange(t);
  };
  return (
    <input
      ref={ref} value={draft} onChange={(e) => type(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } }}
      placeholder={suggested ? shown(suggested) : placeholder ?? (format === "12h" ? "time" : "--:--")}
      aria-label={label} aria-invalid={bad || undefined} maxLength={9} autoComplete="off" spellCheck={false}
      title={bad ? "Type a time like 9:30, 930 or 2pm" : undefined}
      className={cn(cell, "tabular-nums", format === "12h" ? "w-[4.6rem]" : "w-[3.6rem]", suggested && !value && "placeholder:text-muted/80 placeholder:italic", bad && "!border-bad", className)}
    />
  );
}

/** Duration typed like "1.5h", "1h30", "45" (minutes). */
export function DurationField({ value, onChange, label = "Duration", className, suggested }: { value: number | null; onChange: (v: number | null) => void; label?: string; className?: string; suggested?: number | null }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(fmtDuration(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { if (document.activeElement !== ref.current) { setDraft(fmtDuration(value)); setBad(false); } }, [value]);
  const type = (v: string) => {
    setDraft(v); setBad(false);
    const d = parseDuration(v);
    if (d !== undefined && d !== value && (d == null || d <= 2880)) onChange(d);
  };
  const commit = () => {
    const d = parseDuration(draft);
    if (d === undefined || (d != null && d > 2880)) { setBad(true); return; }
    setDraft(fmtDuration(d));
    if (d !== value) onChange(d);
  };
  return (
    <input
      ref={ref} value={draft} onChange={(e) => type(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      placeholder={suggested != null ? fmtDuration(suggested) : "time"} aria-label={label} aria-invalid={bad || undefined} maxLength={12} autoComplete="off"
      title={bad ? "Type a duration like 45, 1.5h or 1h30" : "How long it takes, e.g. 45, 1.5h, 1h30"}
      className={cn(cell, "w-[4.5rem] tabular-nums", suggested != null && value == null && "placeholder:italic", bad && "!border-bad", className)}
    />
  );
}

/** Money typed freely ("¥1,000", "1000"); stored as a number. */
export function MoneyField({ value, onChange, currency, label = "Cost", className }: { value: number | null; onChange: (v: number | null) => void; currency: string; label?: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(fmtMoney(value, currency));
  useEffect(() => { if (document.activeElement !== ref.current) setDraft(fmtMoney(value, currency)); }, [value, currency]);
  const type = (v: string) => { setDraft(v); const n = parseMoney(v); if (n !== undefined && n !== value) onChange(n); };
  return (
    <input
      ref={ref} value={draft} onChange={(e) => type(e.target.value)} onBlur={() => setDraft(fmtMoney(value, currency))}
      placeholder={currency || "$"} aria-label={label} inputMode="decimal" maxLength={14} autoComplete="off"
      className={cn(cell, "w-[4.75rem] text-right tabular-nums", className)}
    />
  );
}

/**
 * Textarea that grows with its content. With `singleLine`, it behaves like a text box that wraps long text onto
 * more lines instead of cutting it off: Enter never adds a line break and pasted line breaks become spaces.
 */
export function AutoText({ value, onChange, placeholder, label, className, maxLength, autoFocus, onBlur, onKeyDown, focusKey, singleLine, title }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string; className?: string; maxLength?: number; autoFocus?: boolean;
  onBlur?: () => void; onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>; focusKey?: string; singleLine?: boolean; title?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref} rows={1} value={value} onChange={(e) => onChange(singleLine ? e.target.value.replace(/\s*[\r\n]+\s*/g, " ") : e.target.value)}
      placeholder={placeholder} aria-label={label} maxLength={maxLength} title={title}
      autoFocus={autoFocus} onBlur={onBlur} data-focus={focusKey}
      onKeyDown={(e) => { onKeyDown?.(e); if (singleLine && e.key === "Enter" && !e.defaultPrevented) e.preventDefault(); }}
      className={cn(cell, "block", className)}
    />
  );
}

/** Input whose width follows its text. */
export function AutoWidth({ value, onChange, placeholder, label, className, focusKey, max = 200, list }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string; className?: string; focusKey?: string; max?: number; list?: string;
}) {
  const n = Math.max(3, Math.min(36, (value || placeholder).length));
  return (
    <input
      value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} maxLength={max} data-focus={focusKey} list={list}
      style={{ width: `calc(${n}ch + 14px)` }} className={cn(cell, "max-w-full", className)}
    />
  );
}

export function IconBtn({ label, onClick, disabled, danger, active, children, className }: {
  label: string; onClick: () => void; disabled?: boolean; danger?: boolean; active?: boolean; children: React.ReactNode; className?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}
      className={cn("grid size-7 shrink-0 place-items-center rounded-md text-muted transition disabled:opacity-30",
        danger ? "hover:bg-bad/10 hover:text-bad" : "hover:bg-surface2 hover:text-ink", active && "bg-accent/12 text-accent", className)}>
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition", checked ? "bg-accent" : "bg-line", className)}>
      <span className={cn("inline-block size-4 rounded-full bg-white shadow transition", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn("grid size-[18px] shrink-0 place-items-center rounded-[5px] border transition", checked ? "border-accent bg-accent text-accentink" : "border-muted/50 bg-surface hover:border-accent")}>
      {checked && <svg viewBox="0 0 16 16" className="size-3" aria-hidden><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </button>
  );
}
