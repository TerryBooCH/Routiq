import { cn } from "@/lib/client/api";
import { fmtDay } from "@/lib/itinerary";

/** A day as a station sign: yellow plate with the day number, the weekday and date beside it. */
export function DayPlate({ n, date, className, compact = false }: { n: number; date: Date | null; className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <div className={cn("grid shrink-0 place-items-center rounded-lg bg-sign px-1.5 pb-1 pt-0.5 text-signink shadow-[inset_0_-3px_0_rgb(0_0_0/0.12)]", compact ? "min-w-9" : "min-w-11")} aria-label={`Day ${n}`}>
        <span className="text-[10px] font-semibold leading-none">Day</span>
        <span className={cn("font-display font-bold leading-none", compact ? "text-[21px]" : "text-[26px]")}>{n}</span>
      </div>
      <div className="min-w-0 font-display leading-tight">
        {date ? (
          compact
            ? <div className="text-lg font-bold">{fmtDay(date, { weekday: "short", day: "numeric", month: "short" })}</div>
            : <>
              <div className="text-[15px] font-semibold text-muted">{fmtDay(date, { weekday: "long" })}</div>
              <div className="text-xl font-bold">{fmtDay(date, { day: "numeric", month: "short" })}</div>
            </>
        ) : <span className="font-sans text-sm text-muted">Add a first day to see dates</span>}
      </div>
    </div>
  );
}

/** Station marker on the day's rail line (a stop). */
export function Station({ dim = false, className }: { dim?: boolean; className?: string }) {
  return <span className={cn("relative z-[1] size-3.5 justify-self-center rounded-full border-[3px] bg-surface", dim ? "border-muted/60" : "border-ink", className)} aria-hidden />;
}

/** A ride: a thick stretch of the rail in line green. */
export function RideBar({ className }: { className?: string }) {
  return <span className={cn("relative z-[1] w-[5px] self-stretch justify-self-center rounded-full bg-sage", className)} aria-hidden />;
}
