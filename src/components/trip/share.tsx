"use client";
import { useState } from "react";
import { Check, Copy, Link2, Loader2, RefreshCw } from "lucide-react";
import { api } from "@/lib/client/api";
import { Dialog, btnPrimary, btnSecondary, inputCls } from "@/components/dialog";
import { Toggle } from "@/components/fields";

/** Turn a read-only link to this trip on or off, and copy it. */
export function ShareDialog({ open, onClose, tripId, initialToken }: { open: boolean; onClose: () => void; tripId: string; initialToken: string | null }) {
  const [token, setToken] = useState(initialToken);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const url = token && typeof window !== "undefined" ? `${window.location.origin}/s/${token}` : "";

  const call = async (method: "POST" | "DELETE", fresh = false) => {
    setBusy(true); setErr("");
    try { const r = await api<{ token: string | null }>(`/api/plans/${tripId}/share${fresh ? "?new=1" : ""}`, { method }); setToken(r.token); setCopied(false); }
    catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setErr("Couldn't copy. Select the link and copy it yourself."); }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Share this trip">
      <div className="space-y-4 text-sm">
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block font-semibold">Anyone with the link can view</span>
            <span className="block text-muted">They see the day-by-day plan, rides and fares. They can't change anything, and your to-dos, lists and booking links stay private.</span>
          </span>
          <span className="flex items-center gap-2 pt-0.5">
            {busy && <Loader2 className="size-4 animate-spin text-muted" />}
            <Toggle checked={!!token} onChange={(on) => void call(on ? "POST" : "DELETE")} label="Share with a link" />
          </span>
        </label>
        {token && (
          <>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Share link" className={`${inputCls} pl-9`} />
              </div>
              <button onClick={() => void copy()} className={btnPrimary}>{copied ? <><Check className="size-4" />Copied</> : <><Copy className="size-4" />Copy link</>}</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a href={url} target="_blank" rel="noreferrer" className={btnSecondary}>Open it</a>
              <button onClick={() => { if (confirm("Make a new link? The old one will stop working.")) void call("POST", true); }} disabled={busy} className={btnSecondary}>
                <RefreshCw className="size-4" />New link
              </button>
            </div>
            <p className="text-xs text-muted">Changes you make show up on the shared page straight away.</p>
          </>
        )}
        {err && <p className="text-bad">{err}</p>}
      </div>
    </Dialog>
  );
}
