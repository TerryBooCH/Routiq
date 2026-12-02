"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, KeyRound, Loader2, Plus, Sparkles, Star, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { AI_MODELS, AI_PROVIDERS, modelName, type AiProvider, type AiSettingsView, type KeyCheck } from "@/lib/ai-models";
import { Toggle } from "@/components/fields";
import { btnPrimary, btnSecondary, inputCls } from "@/components/dialog";

type View = AiSettingsView & { status: Record<AiProvider, { key: string; resting: boolean; reason: string; backIn: number; today: number }[]> };
type Check = { provider: AiProvider; modelName: string; results: KeyCheck[] };

const fmtWait = (s: number) => (s >= 3600 ? `${Math.round(s / 3600)}h` : s >= 60 ? `${Math.round(s / 60)}m` : `${s}s`);

/** Settings > AI: which AI looks prices up, its model, a backup model, and your API keys (like Inno-Day-Byte-1). */
export function AiSettingsSection({ flash }: { flash: (m: string) => void }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<AiProvider>("gemini");
  const [draft, setDraft] = useState("");
  const [prioDraft, setPrioDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    api<View>("/api/settings/ai").then((x) => { setV(x); setTab(x.provider); }).catch((e) => setErr(e instanceof Error ? e.message : "Could not load"));
  }, []);

  const save = async (body: Record<string, unknown>, msg = "Saved") => {
    setBusy(true); setErr(null);
    try { setV(await api<View>("/api/settings/ai", { method: "PUT", body })); flash(msg); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not save"); return false; }
    finally { setBusy(false); }
  };
  const runCheck = async () => {
    setChecking(true); setCheck(null); setErr(null);
    try { setCheck(await api<Check>("/api/settings/ai/check", { body: { provider: tab } })); setV(await api<View>("/api/settings/ai")); }
    catch (e) { setErr(e instanceof Error ? e.message : "Check failed"); }
    finally { setChecking(false); }
  };

  if (!v) return <div className="px-5 py-4 text-sm text-muted">{err ?? <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin" />Loading…</span>}</div>;

  const keys = v.keys[tab];
  const usingServer = !keys.length && v.serverKeys[tab] > 0;
  const status = v.status[tab];
  const resting = status.filter((s) => s.resting);

  return (
    <>
      <Row label="AI for lookups" hint="Finds adult entry prices, opening days and fares, and estimates travel times. Without a key, travel times are worked out from the distance instead. If the chosen one has no keys, the other is used.">
        <Segmented value={v.provider} onChange={(p) => { setTab(p); setCheck(null); void save({ provider: p }); }} options={AI_PROVIDERS.map((p) => ({ value: p.id, label: p.name }))} />
      </Row>

      <div className="flex gap-1 border-b border-line px-5 pt-3">
        {AI_PROVIDERS.map((p) => (
          <button key={p.id} onClick={() => { setTab(p.id); setCheck(null); }}
            className={cn("-mb-px rounded-t-lg border-b-2 px-3 pb-2 text-sm font-semibold", tab === p.id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}>
            {p.name} settings{v.provider === p.id && <span className="ml-1.5 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">in use</span>}
          </button>
        ))}
      </div>

      <Row label="Model" hint="The model every lookup uses.">
        <select value={v.models[tab]} onChange={(e) => void save({ model: { provider: tab, model: e.target.value } })} className={cn(inputCls, "h-10 w-52")} aria-label={`${tab} model`}>
          {AI_MODELS[tab].map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Row>
      <Row label="Backup model" hint="Off by default. Used only while the chosen model is busy, retired, or none of its keys can be used.">
        <select value={v.backupModels[tab]} onChange={(e) => void save({ backupModel: { provider: tab, model: e.target.value } })} className={cn(inputCls, "h-10 w-52")} aria-label={`${tab} backup model`}>
          <option value="">Off</option>
          {AI_MODELS[tab].filter((m) => m.id !== v.models[tab]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Row>

      <div className="space-y-3 px-5 py-4">
        <div>
          <div className="text-sm font-medium">API keys</div>
          <div className="mt-0.5 text-xs text-muted">
            Add as many as you like. Each lookup uses the key that has made the fewest requests today, and moves on to the next one if a key is out of quota, rate limited or invalid.
            {usingServer && <> None added, so the server&apos;s {v.serverKeys[tab]} key{v.serverKeys[tab] === 1 ? "" : "s"} {v.serverKeys[tab] === 1 ? "is" : "are"} used.</>}
            {!keys.length && !v.serverKeys[tab] && <> No {tab === "gemini" ? "Gemini" : "Claude"} key yet.</>}
          </div>
        </div>
        {keys.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {keys.map((k, i) => {
              const st = status[i];
              return (
                <li key={`${k}-${i}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <KeyRound className="size-3.5 shrink-0 text-muted" />
                  <span className="font-mono">{k}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">
                    {st?.resting ? <span className="text-warn">resting {fmtWait(st.backIn)}: {st.reason}</span> : st?.today ? `${st.today} request${st.today === 1 ? "" : "s"} today` : ""}
                  </span>
                  <button onClick={() => void save({ removeKey: { provider: tab, index: i } }, "Key removed")} aria-label={`Remove key ${k}`} className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-bad"><X className="size-3.5" /></button>
                </li>
              );
            })}
          </ul>
        )}
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (draft.trim() && await save({ addKeys: { provider: tab, keys: [draft] } }, "Key added")) setDraft(""); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} type="password" autoComplete="off" spellCheck={false}
            placeholder={tab === "gemini" ? "Paste Gemini API keys (AIza…)" : "Paste Anthropic API keys (sk-ant-…)"} aria-label="New API key" className={cn(inputCls, "h-10 min-w-0 flex-1 font-mono")} />
          <button type="submit" disabled={busy || !draft.trim()} className={btnSecondary}><Plus className="size-4" />Add</button>
        </form>
        <p className="text-xs text-muted">Several at once: separate them with spaces, commas or new lines. Saved keys are only ever shown as their last 4 characters.</p>
      </div>

      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium"><Star className="size-3.5 text-accent" />Priority key</div>
            <div className="mt-0.5 text-xs text-muted">One key (e.g. a paid one) that every lookup tries first while this is on. The normal keys become the backup.</div>
          </div>
          <Toggle checked={v.priorityOn} onChange={(on) => void save({ priorityOn: on })} label="Use the priority key" />
        </div>
        {v.priorityKeys[tab]
          ? <div className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm"><KeyRound className="size-3.5 text-muted" /><span className="flex-1 font-mono">{v.priorityKeys[tab]}</span>
              <button onClick={() => void save({ priorityKey: { provider: tab, key: "" } }, "Priority key removed")} aria-label="Remove priority key" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-bad"><X className="size-3.5" /></button></div>
          : <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (prioDraft.trim() && await save({ priorityKey: { provider: tab, key: prioDraft.trim() } }, "Priority key saved")) setPrioDraft(""); }}>
              <input value={prioDraft} onChange={(e) => setPrioDraft(e.target.value)} type="password" autoComplete="off" placeholder="Priority key" aria-label="Priority key" className={cn(inputCls, "h-10 min-w-0 flex-1 font-mono")} />
              <button type="submit" disabled={busy || !prioDraft.trim()} className={btnSecondary}>Save</button>
            </form>}
      </div>

      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">Check keys</div>
            <div className="mt-0.5 text-xs text-muted">Sends a tiny request (and one with web search) on {modelName(tab, v.models[tab])} with every {tab === "gemini" ? "Gemini" : "Claude"} key and says which work.{resting.length > 0 && ` ${resting.length} resting right now.`}</div>
          </div>
          <button onClick={() => void runCheck()} disabled={checking || (!keys.length && !v.serverKeys[tab] && !v.priorityKeys[tab])} className={btnPrimary}>
            {checking ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{checking ? "Checking…" : "Check keys"}
          </button>
        </div>
        {check && check.provider === tab && (
          <ul className="space-y-1.5 text-sm">
            {check.results.map((r, i) => (
              <li key={i} className="flex items-start gap-2">
                {r.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad" />}
                <span><span className="font-mono">{r.key}</span>{r.priority && <span className="text-muted"> (priority)</span>}: {r.ok
                  ? r.web === false
                    ? <><span className="text-good">works</span><span className="text-warn">, but not with web search</span> <span className="text-muted">({r.webReason}). Price lookups will fall back to AI estimates.</span></>
                    : <span className="text-good">works, web search too ({(r.ms / 1000).toFixed(1)}s)</span>
                  : <span className="text-muted">{r.reason}</span>}</span>
              </li>
            ))}
            {!check.results.length && <li className="text-muted">No keys to check.</li>}
          </ul>
        )}
      </div>
      {err && <p className="px-5 pb-4 text-sm text-bad">{err}</p>}
    </>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0 max-w-md"><div className="text-sm font-medium">{label}</div>{hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface2/60 p-1" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition", value === o.value ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}>{o.label}</button>
      ))}
    </div>
  );
}
