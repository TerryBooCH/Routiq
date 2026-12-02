"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/client/api";

export function Dialog({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal focuses the first button (the close X); start in the field the dialog asks for instead
      const first = d.querySelector<HTMLElement>("[data-autofocus]") ?? d.querySelector<HTMLElement>("input:not([type=hidden]):not([type=file]):not([disabled]), textarea, select, [contenteditable]");
      first?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn("m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-hidden rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl", wide ? "max-w-3xl" : "max-w-lg")}>
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            <h2 className="flex-1 text-xl">{title}</h2>
            <button onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink" aria-label="Close"><X className="size-4" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export const inputCls = "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 placeholder:text-muted/80";
export const labelCls = "text-sm font-semibold text-ink";
export const btnPrimary = "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accentink shadow-card transition hover:brightness-110 disabled:opacity-60";
export const btnSecondary = "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold transition hover:bg-surface2 disabled:opacity-60";
export const btnGhost = "inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition hover:bg-surface2";
