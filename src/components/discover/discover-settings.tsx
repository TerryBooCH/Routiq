"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, ExternalLink, KeyRound, Loader2, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { btnSecondary, inputCls } from "@/components/dialog";

type Name = "youtube" | "tavily";
type View = Record<Name, { key: string; server: boolean }>;
type Check = { name: Name; ok: boolean; note: string } | null;

const INFO: Record<Name, { title: string; gives: string; steps: React.ReactNode; placeholder: string }> = {
  youtube: {
    title: "YouTube key", placeholder: "Paste the key (AIza…)",
    gives: "Turns on the Buzz score: which places recent videos show. Free, no card needed. 100 searches a day; a city uses one for each of Sights, Food and Shops.",
    steps: <>Open <A href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">YouTube Data API v3</A> and press Enable, then <A href="https://console.cloud.google.com/apis/credentials">Create credentials → API key</A>. Skip anything about billing.</>,
  },
  tavily: {
    title: "Travel guides key (Tavily)", placeholder: "Paste the key (tvly-…)",
    gives: "Counts how many travel guides name each place. Free, no card needed. 1,000 searches a month; a city uses one for each of Sights, Food and Shops.",
    steps: <>Sign up at <A href="https://app.tavily.com">app.tavily.com</A> and copy the key it shows you.</>,
  },
};
function A({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-accent hover:underline">{children}<ExternalLink className="size-3" /></a>;
}

/** Settings > Discover: the two free keys that make the rankings better. */
export function DiscoverSettingsSection({ flash }: { flash: (m: string) => void }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<View>("/api/settings/discover").then(setV).catch((e) => setErr(e instanceof Error ? e.message : "Could not load")); }, []);
  if (!v) return <div className="px-5 py-4 text-sm text-muted">{err ?? <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin" />Loading…</span>}</div>;
  return (
    <>
      <p className="px-5 py-4 text-sm text-muted">Discover works without these, from Wikivoyage and Wikipedia. Each key adds one more thing it can count.</p>
      <KeyBox name="tavily" v={v} setV={setV} flash={flash} />
      <KeyBox name="youtube" v={v} setV={setV} flash={flash} />
    </>
  );
}

function KeyBox({ name, v, setV, flash }: { name: Name; v: View; setV: (v: View) => void; flash: (m: string) => void }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Check>(null);
  const [err, setErr] = useState<string | null>(null);
  const i = INFO[name], has = v[name];
  const send = async (method: "PUT" | "POST", body: Record<string, unknown>, done?: string) => {
    setBusy(true); setErr(null); setCheck(null);
    try {
      const r = await api<Partial<View> & { check: Check }>("/api/settings/discover", { method, body });
      if (r.youtube && r.tavily) setV({ youtube: r.youtube, tavily: r.tavily });
      setCheck(r.check);
      if (done && (!r.check || r.check.ok)) { flash(done); setDraft(""); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save"); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 px-5 py-4">
      <div>
        <div className="text-sm font-medium">{i.title}</div>
        <div className="mt-0.5 text-xs text-muted">{i.gives}</div>
      </div>
      {has.key ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line py-1.5 pl-3 pr-1.5 text-sm">
          <KeyRound className="size-3.5 text-muted" /><span className="flex-1 font-mono">{has.key}</span>
          <button onClick={() => void send("POST", { name })} disabled={busy} className="h-9 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-surface2 disabled:opacity-60">{busy ? "Checking…" : "Check"}</button>
          <button onClick={() => void send("PUT", { name, key: "" }, "Key removed")} disabled={busy} aria-label={`Remove ${i.title}`} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-bad"><X className="size-4" /></button>
        </div>
      ) : (
        <>
          <p className="text-sm text-ink/80">{has.server ? "The server's key is used. Add your own to use that instead. " : ""}{i.steps}</p>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void send("PUT", { name, key: draft.trim() }, "Key added"); }}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} type="password" autoComplete="off" spellCheck={false} placeholder={i.placeholder} aria-label={i.title} className={cn(inputCls, "h-10 min-w-0 flex-1 font-mono")} />
            <button type="submit" disabled={busy || !draft.trim()} className={btnSecondary}>{busy && <Loader2 className="size-4 animate-spin" />}{busy ? "Checking…" : "Add"}</button>
          </form>
        </>
      )}
      {check && <p className="flex items-start gap-2 text-sm" role="status">{check.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad" />}<span className={check.ok ? "text-good" : "text-bad"}>{check.ok ? `Key ${check.note}` : `${has.key || has.server ? "This key doesn't work" : "Not saved"}: ${check.note}`}</span></p>}
      {err && <p className="text-sm text-bad">{err}</p>}
    </div>
  );
}
