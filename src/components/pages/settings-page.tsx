"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Trash2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Dialog, ErrorNote, Field, Input, Notice, Select, Skeleton, useToast } from "@/components/ui";
import { useConfig } from "@/components/map";
import { useLocation } from "@/components/providers";
import { api } from "@/lib/client/api";
import { GoogleUsagePanel } from "./google-usage";
import { CURRENCIES } from "@/lib/client/countries";

const W: [string, string, string][] = [["rating", "Rating quality", "Bayesian-adjusted Google rating"], ["volume", "Review volume / popularity", "Log-scaled review count"], ["personal", "Personal relevance", "Your favourites, ratings & history"], ["distance", "Proximity", "Closer to your location scores higher"], ["value", "Value for money", "Lower Google price level"], ["seasonal", "Seasonal relevance", "Place type/tags vs current season"], ["opening", "Opening-hour compatibility", "Open now"]];

export function SettingsPage() {
  const qc = useQueryClient(); const toast = useToast(); const router = useRouter(); const { loc, setLoc } = useLocation();
  const s = useQuery({ queryKey: ["settings"], queryFn: () => api<any>("/api/settings") });
  const cfg = useConfig(); const usage = useQuery({ queryKey: ["g-usage"], queryFn: () => api<any>("/api/google/usage") });
  const [w, setW] = useState<Record<string, number> | null>(null); const [form, setForm] = useState<any>(null);
  const [pw, setPw] = useState({ current: "", next: "" }); const [del, setDel] = useState(false); const [delPw, setDelPw] = useState(""); const [delTxt, setDelTxt] = useState(""); const [err, setErr] = useState<unknown>(null);
  if (s.isLoading || !s.data) return <div className="mx-auto max-w-3xl space-y-4 p-8"><Skeleton className="h-40" /><Skeleton className="h-60" /></div>;
  const d = s.data; const weights = w ?? d.weights; const total = Object.values(weights).reduce((a: number, b: any) => a + Number(b), 0) || 1;
  const f = form ?? { name: d.name, homeCurrency: d.homeCurrency, mode: d.mode, dayStart: d.dayStart, dayEnd: d.dayEnd, defaultRadiusKm: d.defaultRadiusKm };
  const save = async (body: any, msg = "Saved") => { try { await api("/api/settings", { method: "PATCH", body }); toast(msg); qc.invalidateQueries({ queryKey: ["settings"] }); qc.invalidateQueries({ queryKey: ["discover"] }); } catch (e) { toast((e as Error).message, "err"); } };
  const row = (ok: boolean, label: string, hint: string) => <li className="flex items-start gap-3 py-2.5">{ok ? <CheckCircle2 className="mt-0.5 size-4 text-good" /> : <XCircle className="mt-0.5 size-4 text-muted" />}<div><div className="text-sm font-medium">{label}</div><div className="text-xs text-muted">{hint}</div></div></li>;
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 md:px-8 md:py-8">
      <div><h1 className="text-4xl md:text-5xl">Settings</h1></div>

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Profile & planning</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={(e) => setForm({ ...f, name: e.target.value })} /></Field>
          <Field label="Reporting currency" hint="Expenses are converted to this at the time they're entered."><Select value={f.homeCurrency} onChange={(e) => setForm({ ...f, homeCurrency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Default planning style"><Select value={f.mode} onChange={(e) => setForm({ ...f, mode: e.target.value })}><option value="MAX_COVERAGE">Maximum Coverage</option><option value="BALANCED">Balanced</option></Select></Field>
          <Field label="Default search radius (km)"><Input type="number" min={1} max={50} value={f.defaultRadiusKm} onChange={(e) => setForm({ ...f, defaultRadiusKm: Number(e.target.value) })} /></Field>
          <Field label="Day starts"><Input type="time" value={f.dayStart} onChange={(e) => setForm({ ...f, dayStart: e.target.value })} /></Field>
          <Field label="Day usually ends"><Input type="time" value={f.dayEnd} onChange={(e) => setForm({ ...f, dayEnd: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><Button variant="primary" onClick={() => save(f)}>Save</Button>
          <Button onClick={() => save({ home: { lat: loc.lat, lng: loc.lng, label: loc.label } }, `Home set to ${loc.label}`)}>Use current Explore location as home</Button>{d.home && <Badge>Home: {d.home.label}</Badge>}</div>
      </section>

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Recommendation weights</h2>
        <p className="mt-1 text-sm text-muted">Controls how the Routiq score ranks places. Weights are relative; missing metrics are skipped and the rest renormalised.</p>
        <div className="mt-4 space-y-4">{W.map(([k, label, hint]) => <div key={k}><div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className="tabular-nums text-muted">{weights[k]} ({Math.round((weights[k] / total) * 100)}%)</span></div><input type="range" min={0} max={50} value={weights[k]} aria-label={label} onChange={(e) => setW({ ...weights, [k]: Number(e.target.value) })} className="w-full accent-[var(--accent)]" /><div className="text-xs text-muted">{hint}</div></div>)}</div>
        <div className="mt-4 flex gap-2"><Button variant="primary" onClick={() => save({ weights })}>Save weights</Button><Button onClick={() => { setW(d.defaultWeights); save({ weights: d.defaultWeights }, "Reset to defaults"); }}>Reset to defaults</Button></div>
      </section>

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Integrations</h2>
        <ul className="mt-2 divide-y divide-line">
          {row(!!cfg.data?.mapsKey, "Google Maps JavaScript API (browser key)", cfg.data?.mapsKey ? "Interactive maps enabled." : "Set GOOGLE_MAPS_BROWSER_KEY — maps fall back to a schematic view.")}
          {row(!!cfg.data?.googleServerConfigured, "Google Places & Routes (server key)", cfg.data?.googleServerConfigured ? "Enabled — see the usage guard below for counters and limits." : "Set GOOGLE_MAPS_SERVER_KEY for discovery, search, details and routing. Without it Routiq uses saved data and labelled straight-line estimates.")}
          {row(!!cfg.data?.ai.configured, "AI provider", cfg.data?.ai.configured ? `Using ${cfg.data.ai.provider}.` : "Set AI_PROVIDER (openai | anthropic | gemini | ollama) and its key in .env.")}
        </ul>
        <p className="mt-3 text-xs text-muted">Keys live in the server environment and are never sent to your browser (the browser key is restricted to Maps JavaScript).</p>
      </section>

      <GoogleUsagePanel />

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Sample data</h2>
        <p className="mt-1 text-sm text-muted">Realistic places, collections, trips, visits and expenses for Singapore, Japan, Australia and India — clearly marked “Sample” and kept out of your statistics unless you opt in. Remove everything in one click.</p>
        <div className="mt-4 flex gap-2">{d.demoPresent ? <Button variant="danger" onClick={async () => { await api("/api/settings/demo", { body: { action: "remove" } }); toast("Sample data removed"); qc.invalidateQueries(); }}>Remove sample data</Button> : <Button variant="primary" onClick={async () => { await api("/api/settings/demo", { body: { action: "load" } }); toast("Sample data loaded"); qc.invalidateQueries(); }}>Load sample data</Button>}</div>
      </section>

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Security</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); try { await api("/api/settings/password", { body: pw }); toast("Password changed"); setPw({ current: "", next: "" }); } catch (er) { setErr(er); } }}>
          <Field label="Current password"><Input type="password" required autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="New password" hint="10+ characters"><Input type="password" required minLength={10} autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <div className="sm:col-span-2"><ErrorNote error={err} /><Button type="submit" className="mt-2">Change password</Button></div>
        </form>
      </section>

      <section className="rounded-3xl border border-line bg-surface p-6"><h2 className="text-2xl">Your data</h2><p className="mt-1 text-sm text-muted">Export everything as JSON, or permanently delete your account and all its data.</p>
        <div className="mt-4 flex flex-wrap gap-2"><a href="/api/settings/export" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:bg-surface2"><Download className="size-4" />Export all data</a><Button variant="danger" onClick={() => setDel(true)}><Trash2 className="size-4" />Delete account</Button></div></section>

      <Dialog open={del} onClose={() => setDel(false)} title="Delete your account?" footer={<><Button onClick={() => setDel(false)}>Cancel</Button><Button variant="danger" disabled={delTxt !== "DELETE" || !delPw} onClick={async () => { try { await api("/api/settings/account", { method: "DELETE", body: { password: delPw, confirm: "DELETE" } }); router.replace("/login"); router.refresh(); } catch (e) { setErr(e); } }}>Delete everything</Button></>}>
        <Notice tone="bad" className="mb-4">This permanently removes all places, trips, journal entries, photos and expenses. It cannot be undone.</Notice>
        <div className="space-y-3"><Field label="Password"><Input type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /></Field><Field label="Type DELETE to confirm"><Input value={delTxt} onChange={(e) => setDelTxt(e.target.value)} /></Field><ErrorNote error={err} /></div>
      </Dialog>
    </div>
  );
}
