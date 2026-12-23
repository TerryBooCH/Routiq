"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { Landmark, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/client/api";
import { titleCase, type Category, type RankedPlace, type Tag } from "@/lib/discover";

/** Five dots: how famous, or how much buzz. null = not known (the source is off). */
export function Dots({ label, n, tone }: { label: string; n: number | null; tone: "accent" | "sage" }) {
  return (
    <div className="flex items-center gap-2 text-[13px] font-semibold text-ink/80">
      <span className="w-[3.1rem]">{label}</span>
      {n == null
        ? <span className="w-[71px] font-medium text-muted">off</span>
        : <span role="img" aria-label={`${n} out of 5`} className="flex gap-1">{[1, 2, 3, 4, 5].map((i) => <span key={i} className={cn("size-[11px] rounded-full", i <= n ? (tone === "accent" ? "bg-accent" : "bg-sage") : "bg-rail")} />)}</span>}
    </div>
  );
}

export function TagChip({ tag, className }: { tag: Tag; className?: string }) {
  if (!tag) return null;
  return <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-[13px] font-semibold leading-snug", tag === "Must-do" ? "bg-ink text-bg" : tag === "Trending" ? "bg-sage/15 text-sage" : "bg-surface2 text-ink/80", className)}>{tag}</span>;
}

const ICON: Record<Category, typeof Landmark> = { sights: Landmark, food: UtensilsCrossed, shops: ShoppingBag };
/** The place's photo (Wikipedia / Wikimedia), or its kind as an icon when there's none. */
export function PlacePhoto({ photo, category, name, className }: { photo: RankedPlace["photo"]; category: Category; name: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  const Icon = ICON[category];
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-lg bg-surface2", className)}>
      {photo && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={photo.url} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" />
        : <span className="absolute inset-0 grid place-items-center text-muted/70" aria-hidden><Icon className="size-6" /></span>}
    </span>
  );
}

/** Station-number badge: the place's rank, filled once it's kept. The map uses the same one. */
export function RankBadge({ n, on, className }: { n: number; on: boolean; className?: string }) {
  return <span className={cn("grid size-[42px] shrink-0 place-items-center rounded-full border-4 font-display text-xl font-bold leading-none", on ? "border-accent bg-accent text-accentink" : "border-ink bg-surface text-ink", className)}>{n}</span>;
}

/** A box for a city or country: first letters turn into capitals as you type, and the cursor stays where it was. */
export function PlaceInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current != null && document.activeElement === ref.current) ref.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  return (
    <input {...rest} ref={ref} value={value} autoCapitalize="words" autoComplete="off" spellCheck={false}
      onChange={(e) => {
        // while a Japanese / Chinese / Korean keyboard is still composing, leave the text alone
        if ((e.nativeEvent as InputEvent).isComposing) { onChange(e.target.value); return; }
        const v = titleCase(e.target.value);
        if (v !== e.target.value) caret.current = e.target.selectionStart;
        onChange(v);
      }} />
  );
}
