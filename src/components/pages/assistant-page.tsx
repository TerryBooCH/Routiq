"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, MessageSquarePlus, Send, Sparkles, Trash2, Wrench, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Badge, Button, Notice, Segmented, Skeleton, Textarea, useToast } from "@/components/ui";
import { useConfig } from "@/components/map";
import { useLocation } from "@/components/providers";
import { api, cn, fmtMin, hm } from "@/lib/client/api";

const SUGGESTIONS = [
  "Find the most popular restaurants around me",
  "What are the best attractions within 5 km that I haven't visited?",
  "Show all places I saved in Japan",
  "Which countries have I visited?",
  "Is Senso-ji worth visiting? Compare it with Meiji Jingu",
  "Optimise day 1 of my next trip",
];

function Rich({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g).map((p, i) => {
    if (p.startsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith("`")) return <code key={i} className="rounded bg-surface2 px-1 text-[0.9em]">{p.slice(1, -1)}</code>;
    const m = p.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/); if (m) return <a key={i} href={m[2]} target="_blank" rel="noreferrer" className="text-accent underline">{m[1]}</a>;
    return p;
  });
  const lines = text.split("\n"); const out: React.ReactNode[] = []; let list: string[] = [];
  const flush = () => { if (list.length) { out.push(<ul key={out.length} className="my-1.5 list-disc space-y-1 pl-5">{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  for (const l of lines) { const b = l.match(/^\s*[-*•]\s+(.*)/) ?? l.match(/^\s*\d+[.)]\s+(.*)/); if (b) list.push(b[1]); else { flush(); out.push(l.trim() ? <p key={out.length} className="my-1.5">{inline(l)}</p> : null); } }
  flush(); return <>{out}</>;
}

export default function AssistantPage() { return <Suspense fallback={<Skeleton className="m-8 h-96" />}><Assistant /></Suspense>; }

function Assistant() {
  const params = useSearchParams(); const qc = useQueryClient(); const toast = useToast(); const { loc } = useLocation(); const cfg = useConfig();
  const [mode, setMode] = useState<"chat" | "plan">(params.get("plan") ? "plan" : "chat");
  const [convId, setConvId] = useState<string | null>(null); const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [pendingUser, setPendingUser] = useState<string | null>(null);
  const convs = useQuery({ queryKey: ["ai-convs"], queryFn: () => api<any[]>("/api/ai/conversations") });
  const conv = useQuery({ queryKey: ["ai-conv", convId], enabled: !!convId, queryFn: () => api<any>(`/api/ai/conversations/${convId}`) });
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [conv.data?.messages.length, pendingUser, busy]);
  const configured = cfg.data?.ai.configured;

  async function send(t = text) {
    if (!t.trim() || busy) return; setBusy(true); setText(""); setPendingUser(t);
    try {
      let id = convId; if (!id) { id = (await api("/api/ai/conversations", { body: {} })).id; setConvId(id); }
      await api(`/api/ai/conversations/${id}/messages`, { body: { text: t, location: { lat: loc.lat, lng: loc.lng, label: loc.label } } });
      await qc.invalidateQueries({ queryKey: ["ai-conv", id] }); qc.invalidateQueries({ queryKey: ["ai-convs"] });
    } catch (e) { toast((e as Error).message, "err"); setText(t); }
    setPendingUser(null); setBusy(false);
  }
  async function decide(messageId: string, actionId: string, decision: "confirm" | "reject") {
    try { const r = await api("/api/ai/actions", { body: { messageId, actionId, decision } }); toast(r.status === "confirmed" ? "Done" : r.status === "failed" ? `Failed: ${r.result?.error}` : "Dismissed", r.status === "failed" ? "err" : "ok"); qc.invalidateQueries({ queryKey: ["ai-conv", convId] }); qc.invalidateQueries({ queryKey: ["trips"] }); qc.invalidateQueries({ queryKey: ["trip"] }); }
    catch (e) { toast((e as Error).message, "err"); }
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem-4rem)] max-w-6xl md:h-[calc(100dvh-4rem)]">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line p-3 lg:flex">
        <Button onClick={() => { setConvId(null); setMode("chat"); }}><MessageSquarePlus className="size-4" />New chat</Button>
        <ul className="mt-3 flex-1 space-y-0.5 overflow-y-auto">{convs.data?.map((c) => <li key={c.id} className="group flex items-center"><button onClick={() => { setConvId(c.id); setMode("chat"); }} className={cn("min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-sm hover:bg-surface2", convId === c.id && "bg-surface2 font-medium")}>{c.title}</button><button aria-label="Delete conversation" className="p-1.5 text-muted opacity-0 hover:text-bad group-hover:opacity-100" onClick={async () => { await api(`/api/ai/conversations/${c.id}`, { method: "DELETE" }); if (convId === c.id) setConvId(null); qc.invalidateQueries({ queryKey: ["ai-convs"] }); }}><Trash2 className="size-3.5" /></button></li>)}</ul>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3"><div><h1 className="flex items-center gap-2 text-2xl"><Sparkles className="size-5 text-accent" />AI Travel Assistant</h1><p className="text-xs text-muted">Grounded in your places, trips and journal · exploring <b>{loc.label}</b></p></div>
          <Segmented value={mode} onChange={setMode} options={[{ value: "chat", label: "Chat" }, { value: "plan", label: "Plan a trip" }]} /></div>
        {cfg.data && !configured && <Notice className="m-4"><b>No AI provider configured.</b> Add <code>AI_PROVIDER</code> (<code>openai</code>, <code>anthropic</code>, <code>gemini</code> or <code>ollama</code>) and the matching key to <code>.env</code>, then restart. Everything else in Routiq works without it.</Notice>}
        {mode === "plan" ? <Planner enabled={!!configured} /> : (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5" aria-live="polite">
              {!convId && !pendingUser && (
                <div className="mx-auto max-w-xl py-8 text-center"><h2 className="text-3xl">Ask about anywhere you&apos;re headed</h2><p className="mt-2 text-sm text-muted">I use tools to look things up — I won&apos;t invent ratings, hours or travel times, and I&apos;ll say when something is an estimate.</p>
                  <div className="mt-6 grid gap-2 sm:grid-cols-2">{SUGGESTIONS.map((s) => <button key={s} disabled={!configured} onClick={() => send(s)} className="rounded-2xl border border-line bg-surface px-4 py-3 text-left text-sm transition hover:border-accent disabled:opacity-50">{s}</button>)}</div></div>
              )}
              {conv.data?.messages.map((m: any) => (
                <div key={m.id} className={cn("flex", m.role === "user" && "justify-end")}>
                  <div className={cn("max-w-[88%] rounded-3xl px-4 py-3 text-[15px] leading-relaxed", m.role === "user" ? "bg-navy text-white dark:bg-accent dark:text-accentink" : "border border-line bg-surface")} data-testid={`msg-${m.role}`}>
                    {m.role === "user" ? m.content : <Rich text={m.content} />}
                    {m.data?.trace?.length > 0 && <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-2">{m.data.trace.map((t: any, i: number) => <Badge key={i} tone={t.ok ? "neutral" : "warn"} className="gap-1"><Wrench className="size-3" />{t.tool}{!t.ok && " (failed)"}</Badge>)}</div>}
                    {m.data?.pending?.map((a: any) => (
                      <div key={a.id} className="mt-3 rounded-2xl border border-accent/40 bg-accent/5 p-3 text-sm" data-testid="pending-action"><div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-accent" />Proposed change</div><p className="mt-1">{a.summary}</p>
                        {a.status === "pending" ? <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={() => decide(m.id, a.id, "confirm")}><Check className="size-3.5" />Confirm</Button><Button size="sm" onClick={() => decide(m.id, a.id, "reject")}><X className="size-3.5" />Dismiss</Button></div> : <div className="mt-2"><Badge tone={a.status === "confirmed" ? "good" : a.status === "failed" ? "bad" : "neutral"}>{a.status}</Badge>{a.result?.tripId && <Link href={`/trips/${a.result.tripId}`} className="ml-2 text-accent underline">Open trip</Link>}{a.result?.error && <span className="ml-2 text-bad">{a.result.error}</span>}</div>}</div>
                    ))}
                  </div>
                </div>
              ))}
              {pendingUser && <div className="flex justify-end"><div className="max-w-[88%] rounded-3xl bg-navy px-4 py-3 text-white dark:bg-accent dark:text-accentink">{pendingUser}</div></div>}
              {busy && <div className="flex"><div className="rounded-3xl border border-line bg-surface px-4 py-3 text-sm text-muted"><span className="inline-flex gap-1">Researching<span className="animate-pulse">…</span></span></div></div>}
              <div ref={end} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 border-t border-line p-3">
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={configured ? "Ask about places, plans, your history…" : "Configure an AI provider to chat"} disabled={!configured || busy} aria-label="Message" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} className="min-h-11 flex-1 resize-none" />
              <Button type="submit" variant="primary" size="icon" className="size-11" disabled={!configured || !text.trim()} loading={busy} aria-label="Send"><Send className="size-4" /></Button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

function Planner({ enabled }: { enabled: boolean }) {
  const router = useRouter(); const toast = useToast();
  const [prompt, setPrompt] = useState("I have 7 days in India. I want Delhi, Agra, Jaipur and possibly Ranthambore. I want to maximise sightseeing and minimise wasted time.");
  const [busy, setBusy] = useState(false); const [p, setP] = useState<any>(null); const [error, setError] = useState<any>(null); const [accepting, setAccepting] = useState(false);
  async function gen() { setBusy(true); setError(null); setP(null); try { setP(await api("/api/ai/itinerary", { body: { prompt } })); } catch (e) { setError(e); } setBusy(false); }
  async function accept() { setAccepting(true); try { const r = await api("/api/ai/itinerary/accept", { body: p }); toast("Trip created"); router.push(`/trips/${r.tripId}`); } catch (e) { toast((e as Error).message, "err"); } setAccepting(false); }
  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4">
      <div className="rounded-3xl border border-line bg-surface p-5"><h2 className="text-2xl">Describe your trip</h2><p className="mt-1 text-sm text-muted">Routiq pulls real places (Google Places + your saved list), groups them geographically, then validates every day with its deterministic scheduler. Nothing is saved until you accept.</p>
        <Textarea className="mt-3" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Trip description" /><div className="mt-3 flex gap-2"><Button variant="primary" loading={busy} disabled={!enabled || prompt.trim().length < 10} onClick={gen}><Sparkles className="size-4" />Generate itinerary</Button></div>
        {error && <Notice tone="bad" className="mt-3">{error.message}{error.body?.notes?.map((n: string) => <div key={n} className="text-xs">• {n}</div>)}</Notice>}</div>
      {busy && <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>}
      {p && (
        <div className="space-y-4" data-testid="proposal">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-3xl">{p.name}</h2><p className="text-sm text-muted">{p.days.length} days · {p.startDate} → {p.endDate} · {p.mode === "MAX_COVERAGE" ? "Maximum coverage" : "Balanced"}</p></div><div className="flex gap-2"><Button onClick={() => setP(null)}>Discard</Button><Button variant="primary" loading={accepting} onClick={accept}>Accept & create trip</Button></div></div>
          <Notice tone="info"><b>Read before accepting.</b>{p.notes.map((n: string) => <div key={n} className="mt-1 text-sm">• {n}</div>)}<div className="mt-1 text-sm">• {p.usedLlmSelection ? "Places were selected by the AI from verified candidates; the schedule is computed by Routiq." : "AI selection unavailable — a deterministic plan was used."}</div></Notice>
          <div className="grid gap-4 md:grid-cols-2">{p.days.map((d: any) => (
            <section key={d.dayNo} className="rounded-3xl border border-line bg-surface p-5"><div className="flex items-center justify-between"><h3 className="text-xl">Day {d.dayNo} · {d.city}</h3><span className="text-xs text-muted">{d.date}</span></div>
              {d.stops.length ? <ol className="mt-3 space-y-2">{d.stops.map((s: any, i: number) => <li key={s.key} className="flex gap-3 text-sm"><span className="tabular-nums text-muted">{hm(s.arriveMin)}</span><span className="flex-1"><b className="font-medium">{s.name}</b> <span className="text-muted">· {fmtMin(s.durationMin)}{s.legMin ? ` · ${s.legMin} min from previous (est.)` : ""}</span>{s.source === "saved" && <Badge className="ml-1.5" tone="good">saved</Badge>}</span></li>)}</ol> : <p className="mt-3 text-sm text-muted">No places could be assigned.</p>}
              {d.issues.filter((i: any) => i.severity !== "suggestion").length > 0 && <ul className="mt-3 space-y-1">{d.issues.filter((i: any) => i.severity !== "suggestion").slice(0, 4).map((i: any, n: number) => <li key={n} className={cn("text-xs", i.severity === "critical" ? "text-bad" : "text-warn")}>⚠ {i.message}</li>)}</ul>}
              <div className="mt-3 text-xs text-muted">{d.summary.plannedHours} h planned · {d.summary.travelMin} min travel</div></section>
          ))}</div>
        </div>
      )}
    </div>
  );
}
