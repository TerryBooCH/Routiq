"use client";
import { cn } from "@/lib/client/api";

export type Station = { city: string; nights: number; hotel?: string; onClick?: () => void };

/**
 * The cities of a trip drawn as a rail line: one station per place you sleep, with the nights under it.
 * Stations are buttons when they have an onClick (jump to that day).
 */
export function RailStrip({ stations, className, size = "md" }: { stations: Station[]; className?: string; size?: "md" | "sm" }) {
  if (!stations.length) return null;
  return (
    // phones: when the line runs off the edge, fade it out so it's clear there's more to scroll
    <ol className={cn("no-scrollbar flex overflow-x-auto", stations.length > 3 && "max-sm:[mask-image:linear-gradient(to_right,black_82%,transparent)]", className)} aria-label="Where you'll stay">
      {stations.map((s, k) => {
        const first = k === 0, last = k === stations.length - 1;
        const body = (
          <>
            <span className={cn("absolute top-[6px] h-[3px] bg-rail", first ? "left-1/2" : "left-0", last ? "right-1/2" : "right-0", stations.length === 1 && "hidden")} aria-hidden />
            <span className="relative size-[15px] rounded-full border-[3px] border-ink bg-surface transition group-hover/st:border-accent" aria-hidden />
            <span className={cn("mt-1 max-w-[9rem] truncate font-display font-bold leading-tight", size === "sm" ? "text-[15px]" : "text-[17px]")}>{s.city || "?"}</span>
            <span className="text-xs text-muted">{s.nights} night{s.nights === 1 ? "" : "s"}</span>
          </>
        );
        const cls = cn("group/st relative flex shrink-0 flex-col items-center px-3 text-center", size === "sm" ? "min-w-[76px]" : "min-w-[92px]");
        return (
          <li key={k} className="shrink-0">
            {s.onClick
              ? <button type="button" onClick={s.onClick} title={s.hotel ? `Staying at ${s.hotel}` : `Go to ${s.city}`} className={cn(cls, "rounded-lg pb-1 hover:bg-surface2/60")}>{body}</button>
              : <div className={cls}>{body}</div>}
          </li>
        );
      })}
    </ol>
  );
}
