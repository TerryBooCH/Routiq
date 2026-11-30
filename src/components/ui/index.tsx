"use client";
import { Check, ChevronDown, Loader2, Star, X } from "lucide-react";
import { createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/client/api";

/* ---------- Button ---------- */
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "outline" | "danger" | "navy"; size?: "sm" | "md" | "icon"; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = "outline", size = "md", loading, className, children, disabled, ...p }, ref) {
  const v = {
    primary: "bg-accent text-accentink hover:brightness-110 shadow-sm",
    navy: "bg-navy text-white hover:bg-navy/85 dark:bg-surface2 dark:hover:bg-line",
    outline: "border border-line bg-surface hover:bg-surface2",
    ghost: "hover:bg-surface2",
    danger: "bg-bad text-white hover:brightness-110",
  }[variant];
  const s = { sm: "h-9 px-3.5 text-[13px] gap-1.5", md: "h-11 px-5 text-sm gap-2", icon: "h-10 w-10" }[size];
  return (
    <button ref={ref} disabled={disabled || loading} {...p}
      className={cn("inline-flex items-center justify-center rounded-xl font-medium transition active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap", v, s, className)}>
      {loading && <Loader2 className="size-4 animate-spin" />}{children}
    </button>
  );
});

/* ---------- Inputs ---------- */
const field = "w-full rounded-xl border border-line bg-surface px-3.5 text-sm placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cn(field, "h-11", className)} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} {...p} className={cn(field, "py-2 min-h-20", className)} />;
});
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <div className="relative">
      <select ref={ref} {...p} className={cn(field, "h-11 appearance-none pr-8", className)}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3 top-3.5 size-4 text-muted" />
    </div>
  );
});
export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-muted">{hint}</span>}
      {error && <span className="block text-xs text-bad" role="alert">{error}</span>}
    </label>
  );
}

/* ---------- Badges ---------- */
export function Badge({ children, tone = "neutral", className, style }: { children: React.ReactNode; tone?: "neutral" | "accent" | "good" | "warn" | "bad" | "navy"; className?: string; style?: React.CSSProperties }) {
  const t = { neutral: "bg-surface2 text-ink/80", accent: "bg-accent/15 text-accent", good: "bg-good/15 text-good", warn: "bg-warn/15 text-warn", bad: "bg-bad/15 text-bad", navy: "bg-navy text-white" }[tone];
  return <span style={style} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-5", t, className)}>{children}</span>;
}
export function Chip({ active, onClick, children, className }: { active?: boolean; onClick?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition", active ? "border-navy bg-navy text-white dark:border-accent dark:bg-accent dark:text-accentink" : "border-line bg-surface hover:bg-surface2", className)}>
      {children}
    </button>
  );
}

export function Stars({ value, onChange, size = 16 }: { value: number | null | undefined; onChange?: (n: number) => void; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" role={onChange ? "radiogroup" : "img"} aria-label={`${value ?? 0} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n === value ? 0 : n)} aria-label={`${n} star${n > 1 ? "s" : ""}`} className={cn(onChange ? "cursor-pointer hover:scale-110 transition" : "cursor-default")}>
          <Star style={{ width: size, height: size }} className={cn((value ?? 0) >= n ? "fill-accent text-accent" : "text-line")} />
        </button>
      ))}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) { return <div className={cn("skeleton", className)} aria-hidden />; }
export function Spinner() { return <Loader2 className="size-5 animate-spin text-muted" aria-label="Loading" />; }

export function Empty({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-12 place-items-center rounded-full bg-surface2 text-muted">{icon}</div>}
      <h3 className="text-lg">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">{error instanceof Error ? error.message : String(error)}</div>;
}
export function Notice({ tone = "warn", children, className }: { tone?: "warn" | "info" | "bad"; children: React.ReactNode; className?: string }) {
  const t = { warn: "border-warn/30 bg-warn/10", info: "border-line bg-surface2", bad: "border-bad/30 bg-bad/10" }[tone];
  return <div className={cn("rounded-xl border px-3.5 py-2.5 text-sm", t, className)}>{children}</div>;
}

/* ---------- Dialog (native <dialog>: focus trap + Esc for free) ---------- */
export function Dialog({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn("m-auto w-[calc(100%-1.5rem)] rounded-3xl border border-line bg-surface p-0 text-ink shadow-card backdrop:bg-black/50", wide ? "max-w-3xl" : "max-w-lg")}>
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <h2 className="text-xl">{title}</h2>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/* ---------- Drawer (right panel / bottom sheet on mobile) ---------- */
export function Drawer({ open, onClose, title, children, width = "max-w-xl" }: { open: boolean; onClose: () => void; title?: React.ReactNode; children: React.ReactNode; width?: string }) {
  useEffect(() => { if (!open) return; const h = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px]" onClick={onClose} />
      <aside className={cn("absolute bottom-0 right-0 top-0 flex w-full flex-col border-l border-line bg-surface shadow-card max-md:top-12 max-md:rounded-t-3xl", width)} style={{ animation: "slidein .22s ease-out both" }}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1 truncate font-display text-xl">{title}</div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close panel"><X className="size-4" /></Button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </aside>
    </div>
  );
}

/* ---------- Toasts ---------- */
type Toast = { id: number; msg: string; tone: "ok" | "err" };
const ToastCtx = createContext<{ toast: (msg: string, tone?: "ok" | "err") => void }>({ toast: () => {} });
export const useToast = () => useContext(ToastCtx).toast;
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const toast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "err" ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={cn("pointer-events-auto flex max-w-md items-center gap-2 rounded-2xl px-4 py-2.5 text-sm shadow-card page-enter", t.tone === "ok" ? "bg-navy text-white" : "bg-bad text-white")}>
            {t.tone === "ok" ? <Check className="size-4 shrink-0" /> : <X className="size-4 shrink-0" />}{t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Confirm ---------- */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body?: string; confirmLabel: string; resolve: (v: boolean) => void } | null>(null);
  const confirm = useCallback((title: string, opts: { body?: string; confirmLabel?: string } = {}) => new Promise<boolean>((resolve) => setState({ title, body: opts.body, confirmLabel: opts.confirmLabel ?? "Delete", resolve })), []);
  const close = (v: boolean) => { state?.resolve(v); setState(null); };
  const node = (
    <Dialog open={!!state} onClose={() => close(false)} title={state?.title} footer={<><Button onClick={() => close(false)}>Cancel</Button><Button variant="danger" onClick={() => close(true)}>{state?.confirmLabel}</Button></>}>
      <p className="text-sm text-muted">{state?.body ?? "This can't be undone."}</p>
    </Dialog>
  );
  return { confirm, node };
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label?: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-xl border border-line bg-surface2 p-0.5">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cn("flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium transition", value === o.value ? "bg-surface shadow-sm" : "text-muted hover:text-ink")}>{o.label}</button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn("relative whitespace-nowrap px-3.5 py-2.5 text-sm font-medium transition", value === t.id ? "text-ink after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full after:bg-accent" : "text-muted hover:text-ink")}>
          {t.label}{t.count != null && <span className="ml-1.5 text-xs text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
