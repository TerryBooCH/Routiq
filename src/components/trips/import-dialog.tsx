"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClipboardPaste, FileUp, Loader2, TriangleAlert } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { buildTrip, htmlToModel, textToModel, type ImportResult } from "@/lib/import";
import { dayDate, fmtDay, MODE_ICON } from "@/lib/itinerary";
import { Dialog, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/dialog";

function parseClipboard(html: string, text: string): ImportResult {
  if (html && /<table|<li|<p/i.test(html)) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return buildTrip(htmlToModel(doc));
  }
  return buildTrip(textToModel(text));
}

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = (r: ImportResult) => { setResult(r); setTitle(r.title); setStart(r.startDate ?? ""); setError(null); };
  const reset = () => { setResult(null); setError(null); };

  function onPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    try { take(parseClipboard(e.clipboardData.getData("text/html"), e.clipboardData.getData("text/plain"))); }
    catch { setError("Couldn't read that. Try copying the whole document again."); }
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    const text = await f.text();
    try { take(/\.html?$/i.test(f.name) ? parseClipboard(text, "") : buildTrip(textToModel(text))); }
    catch { setError("Couldn't read that file. Use File → Download → Plain text (.txt) or Web page (.html) in Google Docs."); }
  }

  async function create() {
    if (!result) return;
    setBusy(true); setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/plans", {
        body: { title: title.trim() || "Imported trip", startDate: start || null, days: result.days, extras: result.extras },
      });
      router.push(`/trips/${id}`); router.refresh(); // the dialog goes away with this page
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create the trip"); }
    finally { setBusy(false); }
  }

  const spots = result?.days.reduce((n, d) => n + d.entries.reduce((m, e) => m + (e.kind === "activity" ? e.items.length : 0), 0), 0) ?? 0;
  const legs = result?.days.reduce((n, d) => n + d.entries.filter((e) => e.kind === "travel").length, 0) ?? 0;

  return (
    <Dialog open={open} onClose={() => { onClose(); reset(); }} title="Import from Google Docs" wide
      footer={result ? (
        <>
          <button onClick={reset} className={btnGhost}>Paste again</button>
          <button onClick={create} disabled={busy || !result.days.length} className={btnPrimary}>{busy && <Loader2 className="size-4 animate-spin" />}Create trip</button>
        </>
      ) : undefined}>
      {!result ? (
        <div className="space-y-4">
          <ol className="space-y-1 text-sm text-muted">
            <li>1. Open your trip in Google Docs and select everything (<kbd className="rounded bg-surface2 px-1">Ctrl/⌘ A</kbd>), then copy (<kbd className="rounded bg-surface2 px-1">Ctrl/⌘ C</kbd>).</li>
            <li>2. Click the box below and paste (<kbd className="rounded bg-surface2 px-1">Ctrl/⌘ V</kbd>).</li>
          </ol>
          <div
            contentEditable suppressContentEditableWarning onPaste={onPaste} onInput={(e) => { (e.target as HTMLElement).textContent = ""; }}
            role="textbox" aria-label="Paste your Google Doc here" tabIndex={0}
            className="grid min-h-48 cursor-text place-items-center rounded-2xl border-2 border-dashed border-line bg-surface2/40 p-6 text-center text-sm text-muted outline-none transition focus:border-accent focus:bg-accent/5"
          >
            <span className="pointer-events-none select-none">
              <ClipboardPaste className="mx-auto mb-2 size-7 text-accent" />
              Paste here
              <span className="mt-1 block text-xs">Dates like “24 Dec Thu”, times like “2:15am:”, bullets, prices (¥1,000) and “A to B (1hr)” travel lines are understood.</span>
            </span>
          </div>
          <label className="flex items-center justify-center gap-2 text-xs text-muted">
            <FileUp className="size-4" />or upload a <span className="font-medium">.txt</span> / <span className="font-medium">.html</span> download
            <input type="file" accept=".txt,.html,.htm,text/plain,text/html" className="max-w-52 text-xs" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {error && <p role="alert" className="rounded-xl bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <label className="block space-y-1.5"><span className={labelCls}>Trip name</span><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="block space-y-1.5"><span className={labelCls}>First day</span><input className={inputCls} type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          </div>
          <p className="text-sm text-muted">
            Found <b className="text-ink">{result.days.length} days</b>, {spots} spots, {legs} travel legs
            {result.extras.todos.length > 0 && <>, {result.extras.todos.length} to-dos</>}
            {result.extras.lists.length > 0 && <>, {result.extras.lists.length} lists ({result.extras.lists.map((l) => l.title).join(", ")})</>}.
          </p>
          {result.warnings.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-warn/10 p-3 text-sm text-warn">
              {result.warnings.map((w, i) => <li key={i} className="flex gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0" />{w}</li>)}
            </ul>
          )}
          <div className="max-h-[42dvh] overflow-y-auto rounded-xl border border-line">
            {result.days.map((d, i) => (
              <div key={d.id} className={cn("grid grid-cols-[150px_1fr] gap-3 px-3 py-2 text-sm", i > 0 && "border-t border-line")}>
                <div><div className="font-medium">{fmtDay(dayDate(start || null, i)) || `Day ${i + 1}`}</div><div className="truncate text-xs text-muted">{d.city}</div></div>
                <div className="min-w-0 truncate text-muted">
                  {d.entries.length === 0 ? "—" : d.entries.map((e) => e.kind === "travel" ? `${MODE_ICON[e.mode]} ${e.to || e.from}` : e.title || e.items[0]?.text || "…").join("  ·  ")}
                </div>
              </div>
            ))}
          </div>
          {error && <p role="alert" className="rounded-xl bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
