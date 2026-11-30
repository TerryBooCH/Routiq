"use client";
import { useQueryClient } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { Badge, Button, Dialog, ErrorNote, Field, Input, Notice, useToast } from "@/components/ui";
import { api } from "@/lib/client/api";

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null); const [tag, setTag] = useState("");
  const [report, setReport] = useState<any>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  async function run(dryRun: boolean) {
    if (!file) return; setBusy(true); setError(null);
    try { const r = await api("/api/places/import", { body: { content: file.text, filename: file.name, tag: tag || undefined, dryRun } }); setReport({ ...r, dryRun }); if (!dryRun) { toast(`Imported ${r.imported} places`); qc.invalidateQueries({ queryKey: ["places"] }); qc.invalidateQueries({ queryKey: ["tags"] }); } }
    catch (e) { setError(e); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={() => { setReport(null); setFile(null); onClose(); }} title="Import places" wide>
      <div className="space-y-4">
        <Notice tone="info">Supports Google Takeout <b>Saved Places</b> (.json / .csv), JSON arrays and CSV with <code>name, lat, lng</code> columns. Routiq can&apos;t sync your private Google Maps lists automatically — export them from <a className="text-accent underline" href="https://takeout.google.com" target="_blank" rel="noreferrer">Google Takeout</a> and import the file here.</Notice>
        <input ref={input} type="file" accept=".json,.geojson,.csv,text/csv,application/json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setFile({ name: f.name, text: await f.text() }); setReport(null); } }} />
        <button onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-8 text-sm text-muted transition hover:border-accent hover:text-ink"><FileUp className="size-6" />{file ? <b className="text-ink">{file.name}</b> : "Choose a file"}</button>
        <Field label="Tag every imported place (optional)"><Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. Takeout 2026" /></Field>
        <ErrorNote error={error} />
        {report && (
          <div className="space-y-2 rounded-2xl bg-surface2 p-4 text-sm">
            <div className="flex flex-wrap gap-2"><Badge tone="good">{report.imported} {report.dryRun ? "would be imported" : "imported"}</Badge><Badge tone="warn">{report.duplicates.length} duplicates skipped</Badge><Badge tone={report.unresolved.length ? "bad" : "neutral"}>{report.unresolved.length} unresolved</Badge><Badge>{report.total} rows</Badge></div>
            {report.duplicates.length > 0 && <details><summary className="cursor-pointer text-muted">Duplicates</summary><ul className="mt-1 list-disc pl-5">{report.duplicates.slice(0, 20).map((d: any, i: number) => <li key={i}>{d.name} ≈ {d.matches.join(", ")}</li>)}</ul></details>}
            {report.unresolved.length > 0 && <details open><summary className="cursor-pointer text-muted">Could not be placed on the map</summary><ul className="mt-1 list-disc pl-5">{report.unresolved.slice(0, 20).map((d: any, i: number) => <li key={i}>{d.name || "(unnamed)"} — {d.reason}</li>)}</ul></details>}
          </div>
        )}
        <div className="flex justify-end gap-2"><Button disabled={!file} loading={busy} onClick={() => run(true)}>Preview</Button><Button variant="primary" disabled={!file || report?.dryRun === false} loading={busy} onClick={() => run(false)}>Import</Button></div>
      </div>
    </Dialog>
  );
}
