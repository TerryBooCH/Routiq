"use client";
import { useState } from "react";
import { Check, Compass, Download, KeyRound, Loader2, Monitor, Moon, Palette, Sparkles, Sun, Trash2, User } from "lucide-react";
import { AiSettingsSection } from "@/components/ai-settings";
import { DiscoverSettingsSection } from "@/components/discover/discover-settings";
import { api, cn } from "@/lib/client/api";
import { MODE_LABEL, TRAVEL_MODES, type TravelMode } from "@/lib/itinerary";
import type { Prefs } from "@/lib/prefs";
import { usePrefs } from "@/components/prefs";
import { Toggle } from "@/components/fields";
import { btnPrimary, btnSecondary, inputCls, labelCls } from "@/components/dialog";

export function SettingsView() {
  const { prefs, setPrefs, user, setUser } = usePrefs();
  const [saved, setSaved] = useState<string | null>(null);
  const flash = (m: string) => { setSaved(m); setTimeout(() => setSaved(null), 2000); };

  const savePrefs = async (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try { await api("/api/settings", { method: "PUT", body: { prefs: p } }); flash("Saved"); }
    catch (e) { flash(e instanceof Error ? e.message : "Could not save"); }
  };

  return (
    <div className="page-enter mx-auto max-w-3xl space-y-6 px-5 py-6 sm:px-8 sm:py-10">
      <header className="flex items-end justify-between">
        <div><h1 className="text-3xl">Settings</h1><p className="mt-1 text-sm text-muted">Your account and how Routiq shows things.</p></div>
        <span className={cn("inline-flex items-center gap-1.5 text-sm text-good transition", saved ? "opacity-100" : "opacity-0")} aria-live="polite"><Check className="size-4" />{saved}</span>
      </header>

      <Section icon={<User className="size-4" />} title="Profile">
        <ProfileForm name={user.name} email={user.email} onSaved={(n) => { setUser({ ...user, name: n }); flash("Saved"); }} />
      </Section>

      <Section icon={<Palette className="size-4" />} title="Preferences">
        <Row label="Time format" hint="How times are shown. You can always type 930, 2pm or 14:30.">
          <Segmented value={prefs.timeFormat} onChange={(v) => savePrefs({ timeFormat: v })} options={[{ value: "12h", label: "2:30pm" }, { value: "24h", label: "14:30" }]} />
        </Row>
        <Row label="Theme">
          <Segmented value={prefs.theme} onChange={(v) => savePrefs({ theme: v })} options={[
            { value: "system", label: <><Monitor className="size-3.5" />Auto</> }, { value: "light", label: <><Sun className="size-3.5" />Light</> }, { value: "dark", label: <><Moon className="size-3.5" />Dark</> },
          ]} />
        </Row>
        <Row label="Default currency" hint="Used for new trips. Each trip can have its own.">
          <input defaultValue={prefs.currency} maxLength={6} onBlur={(e) => e.target.value !== prefs.currency && savePrefs({ currency: e.target.value.trim() || "$" })}
            className={cn(inputCls, "h-10 w-24 text-center")} aria-label="Default currency" />
        </Row>
        <Row label="Default travel mode" hint="What a new travel row starts as.">
          <select value={prefs.defaultMode} onChange={(e) => savePrefs({ defaultMode: e.target.value as TravelMode })} className={cn(inputCls, "h-10 w-44")} aria-label="Default travel mode">
            {TRAVEL_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </select>
        </Row>
        <Row label="Timing hints" hint="Show clashes, tight changes and free time between rows of a day.">
          <Toggle checked={prefs.showGaps} onChange={(v) => savePrefs({ showGaps: v })} label="Show timing hints" />
        </Row>
      </Section>

      <Section icon={<Sparkles className="size-4" />} title="AI"><AiSettingsSection flash={flash} /></Section>

      <Section id="discover" icon={<Compass className="size-4" />} title="Discover"><DiscoverSettingsSection flash={flash} /></Section>

      <Section icon={<KeyRound className="size-4" />} title="Password"><PasswordForm onDone={() => flash("Password changed")} /></Section>

      <Section icon={<Download className="size-4" />} title="Your data">
        <Row label="Export everything" hint="All trips, to-dos and lists as a JSON file.">
          <a href="/api/settings/export" className={btnSecondary}><Download className="size-4" />Download</a>
        </Row>
        <DeleteAccount />
      </Section>
    </div>
  );
}

function Section({ icon, title, children, id }: { icon: React.ReactNode; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-2xl border border-line bg-surface shadow-card">
      <h2 className="flex items-center gap-2 border-b border-line px-5 py-3.5 text-base"><span className="text-accent">{icon}</span>{title}</h2>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0"><div className="text-sm font-medium">{label}</div>{hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}</div>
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

function ProfileForm({ name, email, onSaved }: { name: string; email: string; onSaved: (n: string) => void }) {
  const [v, setV] = useState(name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="grid gap-4 px-5 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { await api("/api/settings", { method: "PUT", body: { name: v.trim() } }); onSaved(v.trim()); } catch (x) { setErr(x instanceof Error ? x.message : "Could not save"); }
      setBusy(false);
    }}>
      <label className="block space-y-1.5"><span className={labelCls}>Name</span><input className={inputCls} value={v} onChange={(e) => setV(e.target.value)} required maxLength={100} /></label>
      <label className="block space-y-1.5"><span className={labelCls}>Email</span><input className={cn(inputCls, "text-muted")} value={email} readOnly /></label>
      <button type="submit" disabled={busy || v.trim() === name || !v.trim()} className={btnPrimary}>{busy && <Loader2 className="size-4 animate-spin" />}Save</button>
      {err && <p className="text-sm text-bad sm:col-span-3">{err}</p>}
    </form>
  );
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="grid gap-4 px-5 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      const f = new FormData(e.currentTarget); const form = e.currentTarget;
      try { await api("/api/settings/password", { body: { current: f.get("current"), next: f.get("next") } }); form.reset(); onDone(); }
      catch (x) { setErr(x instanceof Error ? x.message : "Could not change password"); }
      setBusy(false);
    }}>
      <label className="block space-y-1.5"><span className={labelCls}>Current password</span><input className={inputCls} name="current" type="password" required autoComplete="current-password" /></label>
      <label className="block space-y-1.5"><span className={labelCls}>New password</span><input className={inputCls} name="next" type="password" required minLength={10} autoComplete="new-password" /></label>
      <button type="submit" disabled={busy} className={btnPrimary}>{busy && <Loader2 className="size-4 animate-spin" />}Change</button>
      {err && <p className="text-sm text-bad sm:col-span-3">{err}</p>}
    </form>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!open) return (
    <Row label="Delete account" hint="Permanently deletes your account and all trips.">
      <button onClick={() => setOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-bad/40 px-4 text-sm font-medium text-bad hover:bg-bad/10"><Trash2 className="size-4" />Delete…</button>
    </Row>
  );
  return (
    <form className="space-y-3 bg-bad/5 px-5 py-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      const f = new FormData(e.currentTarget);
      try { await api("/api/settings/account", { method: "DELETE", body: { password: f.get("password") } }); location.href = "/login"; }
      catch (x) { setErr(x instanceof Error ? x.message : "Could not delete"); setBusy(false); }
    }}>
      <p className="text-sm text-bad">This permanently deletes your account and every trip. Enter your password to confirm.</p>
      <div className="flex flex-wrap gap-2">
        <input className={cn(inputCls, "h-10 max-w-xs")} name="password" type="password" required autoComplete="current-password" placeholder="Password" aria-label="Password" />
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-bad px-4 text-sm font-medium text-white hover:brightness-110 disabled:opacity-60">{busy && <Loader2 className="size-4 animate-spin" />}Delete forever</button>
        <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-xl px-4 text-sm hover:bg-surface2">Cancel</button>
      </div>
      {err && <p className="text-sm text-bad">{err}</p>}
    </form>
  );
}
