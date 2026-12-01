"use client";
import { useState } from "react";
import { ExternalLink, Loader2, Search } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { fareSearchUrl, type FareQuery } from "@/lib/fare";
import { useTrip } from "./context";

export type FareResult =
  | { found: true; amount: number; currency: string; note: string; sources: { title: string; url: string }[]; estimate?: boolean }
  | { found: false; note: string; searchUrl: string };

/** Ask the server to look up one adult fare / adult entry price. */
export async function lookupFare(q: FareQuery & { date?: string; currency?: string }): Promise<FareResult> {
  return api<FareResult>("/api/lookup/price", { method: "POST", body: q });
}

/**
 * "Find adult fare" button. With online lookup switched on it fills the price in;
 * without it, it opens a Google search for the adult fare so you can type it in.
 */
export function FareButton({ query, date, onResult, label = "Find adult fare", className, compact }: {
  query: FareQuery; date?: string;
  /** every usable answer (found or not: "not found" can still carry opening info) */
  onResult: (r: FareResult) => void; label?: string; className?: string;
  /** icon only (for tight rows); the result shows as a tooltip */
  compact?: boolean;
}) {
  const { fareLookup, cur } = useTrip();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; url?: string; link?: string } | null>(null);
  const ready = query.kind === "ride" ? !!(query.from?.trim() && query.to?.trim()) : !!query.place?.trim();
  const base = cn("inline-flex h-7 items-center gap-1 rounded-lg bg-surface px-2 text-xs font-bold text-accent ring-1 ring-line hover:ring-accent disabled:opacity-50", className);

  if (compact) {
    const icon = "grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink";
    if (!ready) return <span className="size-7" />;
    if (!fareLookup || (msg?.link === "search Google" && msg.url)) {
      return <a href={msg?.url ?? fareSearchUrl(query)} target="_blank" rel="noreferrer" aria-label={`${label} on Google`} title={msg ? `${msg.text}. Search Google instead` : `${label} on Google`} className={icon}><Search className="size-3.5" /></a>;
    }
    return (
      <button type="button" onClick={() => void run()} disabled={busy} aria-label={label} title={msg?.text ?? label} className={cn(icon, msg?.link === "source" && "text-good")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
      </button>
    );
  }

  if (!fareLookup) {
    return ready
      ? <a href={fareSearchUrl(query)} target="_blank" rel="noreferrer" title="Search Google for the adult price, then type it in" className={base}><Search className="size-3.5" />{label}</a>
      : null;
  }

  async function run() {
    setBusy(true); setMsg(null);
    try {
      const r = await lookupFare({ ...query, date, currency: cur });
      if (!(!r.found && /search failed|no-key/i.test(r.note))) onResult(r);
      if (r.found) {
        setMsg({ text: r.estimate ? r.note : r.note ? `Adult: ${r.note}` : "Adult price found", url: r.sources[0]?.url, link: r.sources[0]?.url ? "source" : undefined });
      } else setMsg({ text: r.note === "no-key" ? "Add an AI key in Settings to look prices up" : r.note || "Couldn't find it", url: r.searchUrl, link: "search Google" });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Lookup failed", url: fareSearchUrl(query), link: "search Google" });
    } finally { setBusy(false); }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={run} disabled={busy || !ready} title={ready ? "Search online for the adult price" : "Fill in the place first"} className={base}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}{busy ? "Searching…" : label}
      </button>
      {msg && (
        <span className="text-xs text-muted">
          {msg.text}
          {msg.url && <> · <a href={msg.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-accent hover:underline">{msg.link}<ExternalLink className="size-3" /></a></>}
        </span>
      )}
    </span>
  );
}
