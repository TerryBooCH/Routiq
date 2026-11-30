"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, ErrorNote, Field, Input, Notice, Select, Skeleton, Textarea, useConfirm, useToast } from "@/components/ui";
import { ApiError, api, cn, fmtDate } from "@/lib/client/api";
import { CURRENCIES } from "@/lib/client/countries";

const CATS = ["FLIGHT", "ACCOMMODATION", "FOOD", "TRANSPORT", "ATTRACTION", "SHOPPING", "OTHER"];
const CAT_COLOR: Record<string, string> = { FLIGHT: "#0369a1", ACCOMMODATION: "#7c3aed", FOOD: "#c2410c", TRANSPORT: "#475569", ATTRACTION: "#0f766e", SHOPPING: "#db2777", OTHER: "#64748b" };
const nf = (n: number, c = 2) => n.toLocaleString(undefined, { maximumFractionDigits: c, minimumFractionDigits: n % 1 ? c : 0 });

export function Expenses({ trip, tripId }: { trip?: any; tripId?: string }) {
  const id = tripId ?? trip?.id; const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const list = useQuery({ queryKey: ["expenses", id ?? "all"], queryFn: () => api<any[]>(`/api/expenses${id ? `?tripId=${id}` : ""}`) });
  const sum = useQuery({ queryKey: ["expenses-summary", id ?? "all"], queryFn: () => api<any>(`/api/expenses/summary${id ? `?tripId=${id}` : ""}`) });
  const stops: { id: string; label: string }[] = trip ? trip.days.flatMap((d: any) => d.stops.filter((s: any) => s.place).map((s: any) => ({ id: s.id, label: `Day ${d.dayNo} · ${s.place.name}` }))) : [];
  const [f, setF] = useState({ category: "FOOD", description: "", amount: "", currency: trip?.currency ?? "SGD", spentOn: new Date().toISOString().slice(0, 10), fxRate: "", stopId: "" });
  const [needsRate, setNeedsRate] = useState<{ base: string; quote: string } | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["expenses"] }); qc.invalidateQueries({ queryKey: ["expenses-summary"] }); qc.invalidateQueries({ queryKey: ["trip", id] }); };
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await api("/api/expenses", { body: { tripId: id ?? null, stopId: f.stopId || null, category: f.category, description: f.description, amount: Number(f.amount), currency: f.currency, spentOn: f.spentOn, fxRate: f.fxRate ? Number(f.fxRate) : null } });
      setF({ ...f, description: "", amount: "", fxRate: "", stopId: "" }); setNeedsRate(null); refresh(); toast("Expense added");
    } catch (err) { if (err instanceof ApiError && err.body?.needsRate) setNeedsRate({ base: err.body.base, quote: err.body.quote }); setError(err); }
    setBusy(false);
  }
  const s = sum.data; const maxCat = Math.max(1, ...(s?.byCategory.map((c: any) => c.amount) ?? [1])); const maxDay = Math.max(1, ...(s?.byDay.map((c: any) => c.amount) ?? [1]));
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
      <div className="space-y-6">
        <div className="rounded-3xl bg-navy p-6 text-white">
          <div className="text-xs uppercase tracking-wide text-white/60">Total spent ({s?.homeCurrency ?? "SGD"})</div>
          <div className="font-display text-5xl" data-testid="expense-total">{s ? nf(s.total) : "—"}</div>
          {s?.budget && (s.budget.utilisation != null ? <div className="mt-4"><div className="flex justify-between text-xs text-white/70"><span>Budget {nf(s.budget.amount, 0)} {s.budget.currency} ≈ {nf(s.budget.amountHome, 0)} {s.homeCurrency}</span><span>{s.budget.utilisation}% used</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/15"><div className={cn("h-full rounded-full", s.budget.utilisation > 100 ? "bg-bad" : s.budget.utilisation > 85 ? "bg-warn" : "bg-accent")} style={{ width: `${Math.min(100, s.budget.utilisation)}%` }} /></div></div> : <p className="mt-3 text-xs text-white/60">{s.budget.note}</p>)}
        </div>
        <section><h3 className="mb-3 text-xl">By category</h3>{sum.isLoading ? <Skeleton className="h-24" /> : s?.byCategory.length ? <ul className="space-y-2.5">{s.byCategory.map((c: any) => <li key={c.category}><div className="mb-1 flex justify-between text-sm"><span>{c.category[0] + c.category.slice(1).toLowerCase()}</span><span className="tabular-nums">{nf(c.amount)}</span></div><div className="h-2 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full" style={{ width: `${(c.amount / maxCat) * 100}%`, background: CAT_COLOR[c.category] }} /></div></li>)}</ul> : <p className="text-sm text-muted">No expenses yet.</p>}</section>
        <section><h3 className="mb-3 text-xl">Daily spending</h3>{s?.byDay.length ? <div className="flex h-32 items-end gap-1.5" role="img" aria-label="Daily spending bars">{s.byDay.map((d: any) => <div key={d.date} className="group relative flex-1"><div className="rounded-t-md bg-accent/80 transition group-hover:bg-accent" style={{ height: `${(d.amount / maxDay) * 100}%`, minHeight: 3 }} /><div className="absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-navy px-1.5 py-0.5 text-[10px] text-white group-hover:block">{fmtDate(d.date, { day: "numeric", month: "short" })}: {nf(d.amount)}</div></div>)}</div> : <p className="text-sm text-muted">—</p>}</section>
        {s?.byCurrency.length > 0 && <p className="text-xs text-muted">Original amounts: {s.byCurrency.map((c: any) => `${nf(c.amount)} ${c.currency}`).join(" · ")}. Conversion uses the rate recorded when each expense was added — historical rates are never rewritten.</p>}
      </div>
      <div className="space-y-5">
        <form onSubmit={add} className="space-y-3 rounded-3xl border border-line bg-surface p-5">
          <h3 className="text-xl">Add expense</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{c[0] + c.slice(1).toLowerCase()}</option>)}</Select></Field>
            <Field label="Date"><Input type="date" required value={f.spentOn} onChange={(e) => setF({ ...f, spentOn: e.target.value })} /></Field>
            <Field label="Description" className="sm:col-span-2"><Input required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ramen at Ichiran" /></Field>
            <Field label="Amount"><Input type="number" required min="0.01" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            {needsRate && <Field label={`Exchange rate (1 ${needsRate.base} = ? ${needsRate.quote})`} className="sm:col-span-2" hint="No stored or online rate was found. This rate is saved with the expense."><Input type="number" step="any" min="0" value={f.fxRate} onChange={(e) => setF({ ...f, fxRate: e.target.value })} required /></Field>}
            {stops.length > 0 && <Field label="Link to itinerary stop (optional)" className="sm:col-span-2"><Select value={f.stopId} onChange={(e) => setF({ ...f, stopId: e.target.value })}><option value="">—</option>{stops.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Field>}
          </div>
          {!needsRate && <Field label="Custom exchange rate (optional)" hint="Leave blank to use your latest stored rate or the live ECB rate."><Input type="number" step="any" min="0" value={f.fxRate} onChange={(e) => setF({ ...f, fxRate: e.target.value })} /></Field>}
          <ErrorNote error={needsRate ? null : error} />
          <Button type="submit" variant="primary" loading={busy}><Plus className="size-4" />Add expense</Button>
        </form>
        <div className="flex items-center justify-between"><h3 className="text-xl">Transactions</h3><a href={`/api/expenses/export${id ? `?tripId=${id}` : ""}`} className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-[13px] font-medium hover:bg-surface2"><Download className="size-3.5" />Export CSV</a></div>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {list.data?.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-4 py-3" data-testid="expense-row"><span className="size-2.5 shrink-0 rounded-full" style={{ background: CAT_COLOR[x.category] }} /><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{x.description}</div><div className="text-xs text-muted">{fmtDate(x.spentOn, { day: "numeric", month: "short" })} · {x.category.toLowerCase()}{x.currency !== x.homeCurrency && ` · ${nf(x.amount)} ${x.currency} @ ${Number(x.fxRate.toPrecision(5))} (${x.fxSource})`}</div></div><div className="text-right text-sm font-medium tabular-nums">{nf(x.amountHome)} <span className="text-xs text-muted">{x.homeCurrency}</span></div>
              <button aria-label={`Delete ${x.description}`} className="text-muted hover:text-bad" onClick={async () => { if (await confirm("Delete this expense?")) { await api(`/api/expenses/${x.id}`, { method: "DELETE" }); refresh(); } }}><Trash2 className="size-4" /></button></li>
          ))}
          {list.data && !list.data.length && <li className="px-4 py-8 text-center text-sm text-muted">No expenses yet.</li>}
        </ul>
      </div>
      {node}
    </div>
  );
}

type FieldDef = { key: string; label: string; type?: "text" | "datetime-local" | "url" | "number" | "textarea" | "select"; options?: string[]; required?: boolean; span2?: boolean };
const SECTIONS: { kind: string; title: string; hint?: string; fields: FieldDef[]; summary: (x: any) => React.ReactNode }[] = [
  { kind: "flights", title: "Flights", fields: [{ key: "airline", label: "Airline" }, { key: "number", label: "Flight no." }, { key: "origin", label: "From (e.g. SIN)", required: true }, { key: "destination", label: "To (e.g. HND)", required: true }, { key: "departAt", label: "Departs", type: "datetime-local" }, { key: "arriveAt", label: "Arrives", type: "datetime-local" }, { key: "reference", label: "Booking reference" }, { key: "url", label: "Booking URL", type: "url" }, { key: "notes", label: "Notes", type: "textarea", span2: true }], summary: (x) => <><b>{x.origin} → {x.destination}</b> {x.airline} {x.number}{x.departAt && <span className="text-muted"> · {fmtDate(x.departAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: undefined } as any)}</span>}</> },
  { kind: "accommodations", title: "Accommodation", fields: [{ key: "name", label: "Name", required: true }, { key: "address", label: "Address" }, { key: "checkIn", label: "Check-in", type: "datetime-local" }, { key: "checkOut", label: "Check-out", type: "datetime-local" }, { key: "reference", label: "Booking reference" }, { key: "url", label: "Booking URL", type: "url" }, { key: "cost", label: "Cost", type: "number" }, { key: "currency", label: "Currency" }, { key: "notes", label: "Notes", type: "textarea", span2: true }], summary: (x) => <><b>{x.name}</b>{x.address && <span className="text-muted"> · {x.address}</span>}</> },
  { kind: "transports", title: "Transport bookings", fields: [{ key: "type", label: "Type", type: "select", options: ["Train", "Bus", "Ferry", "Car rental", "Transfer", "Other"], required: true }, { key: "provider", label: "Provider" }, { key: "origin", label: "From" }, { key: "destination", label: "To" }, { key: "departAt", label: "Departs", type: "datetime-local" }, { key: "reference", label: "Reference" }, { key: "url", label: "URL", type: "url" }, { key: "notes", label: "Notes", type: "textarea", span2: true }], summary: (x) => <><b>{x.type}</b> {x.origin && `${x.origin} → ${x.destination ?? ""}`} <span className="text-muted">{x.provider}</span></> },
  { kind: "reservations", title: "Reservations", fields: [{ key: "title", label: "What", required: true }, { key: "at", label: "When", type: "datetime-local" }, { key: "reference", label: "Reference" }, { key: "url", label: "URL", type: "url" }, { key: "notes", label: "Notes", type: "textarea", span2: true }], summary: (x) => <><b>{x.title}</b>{x.at && <span className="text-muted"> · {new Date(x.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>}</> },
];

export function Prep({ trip }: { trip: any }) {
  return (
    <div className="space-y-10">
      <Notice tone="info">Booking references, documents and emergency details are stored only in your private database and shown only when you&apos;re signed in. They&apos;re never exposed through public URLs.</Notice>
      <Checklist trip={trip} />
      {SECTIONS.map((s) => <PrepSection key={s.kind} tripId={trip.id} def={s} />)}
    </div>
  );
}

function PrepSection({ tripId, def }: { tripId: string; def: (typeof SECTIONS)[number] }) {
  const qc = useQueryClient(); const toast = useToast(); const { confirm, node } = useConfirm();
  const q = useQuery({ queryKey: ["prep", tripId, def.kind], queryFn: () => api<any[]>(`/api/trips/${tripId}/prep/${def.kind}`) });
  const [open, setOpen] = useState(false); const [v, setV] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== "").map(([k, x]) => [k, def.fields.find((f) => f.key === k)?.type === "number" ? Number(x) : def.fields.find((f) => f.key === k)?.type === "datetime-local" ? new Date(x).toISOString() : x]));
    try { await api(`/api/trips/${tripId}/prep/${def.kind}`, { body }); setV({}); setOpen(false); qc.invalidateQueries({ queryKey: ["prep", tripId, def.kind] }); qc.invalidateQueries({ queryKey: ["trip", tripId] }); toast("Saved"); } catch (err) { setError(err); }
    setBusy(false);
  }
  return (
    <section data-testid={`prep-${def.kind}`}>
      <div className="mb-3 flex items-center justify-between"><h3 className="text-2xl">{def.title}</h3><Button size="sm" onClick={() => setOpen(!open)}><Plus className="size-4" />Add</Button></div>
      {open && (
        <form onSubmit={add} className="mb-4 space-y-3 rounded-2xl border border-line bg-surface p-4">
          <div className="grid gap-3 sm:grid-cols-2">{def.fields.map((f) => (
            <Field key={f.key} label={f.label} className={f.span2 ? "sm:col-span-2" : undefined}>
              {f.type === "textarea" ? <Textarea value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} /> : f.type === "select" ? <Select required={f.required} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}><option value="">—</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</Select> : <Input type={f.type ?? "text"} required={f.required} step={f.type === "number" ? "any" : undefined} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}
            </Field>))}</div>
          <ErrorNote error={error} /><div className="flex justify-end gap-2"><Button type="button" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
        </form>
      )}
      <ul className="space-y-2">{q.data?.map((x) => (
        <li key={x.id} className="flex items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm"><div className="min-w-0 flex-1">{def.summary(x)}<div className="mt-1 flex flex-wrap gap-2 text-xs text-muted">{x.reference && <Badge>Ref {x.reference}</Badge>}{x.url && <a href={x.url} target="_blank" rel="noreferrer" className="text-accent underline">Booking link</a>}{x.notes && <span>{x.notes}</span>}</div></div>
          <button aria-label="Delete" className="text-muted hover:text-bad" onClick={async () => { if (await confirm("Delete this entry?")) { await api(`/api/prep/${def.kind}/${x.id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["prep", tripId, def.kind] }); } }}><Trash2 className="size-4" /></button></li>))}
        {q.data && !q.data.length && <li className="rounded-2xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Nothing added yet.</li>}</ul>
      {node}
    </section>
  );
}

const KINDS = [["PACKING", "Packing list"], ["CHECKLIST", "To-do checklist"], ["DOCUMENT", "Travel documents"], ["EMERGENCY", "Emergency information"]] as const;
const TEMPLATE: Record<string, string[]> = { PACKING: ["Passport", "Phone charger", "Power adapter", "Medication", "Comfortable shoes"], CHECKLIST: ["Check passport validity (6+ months)", "Travel insurance", "Notify bank", "Download offline maps", "Check visa requirements"], DOCUMENT: [], EMERGENCY: ["Local emergency number", "Nearest embassy address", "Insurance policy number"] };
function Checklist({ trip }: { trip: any }) {
  const qc = useQueryClient(); const [text, setText] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ["prep", trip.id, "packing"], queryFn: () => api<any[]>(`/api/trips/${trip.id}/prep/packing`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["prep", trip.id, "packing"] });
  const add = async (kind: string, label: string) => { if (!label.trim()) return; await api(`/api/trips/${trip.id}/prep/packing`, { body: { label, kind } }); refresh(); };
  return (
    <div className="grid gap-6 md:grid-cols-2" data-testid="checklists">
      {KINDS.map(([kind, title]) => {
        const items = (q.data ?? []).filter((i) => i.kind === kind); const done = items.filter((i) => i.done).length;
        return (
          <section key={kind} className="rounded-3xl border border-line bg-surface p-5">
            <div className="flex items-center justify-between"><h3 className="text-xl">{title}</h3>{items.length > 0 && <span className="text-xs text-muted">{done}/{items.length}</span>}</div>
            {items.length > 0 && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-good transition-all" style={{ width: `${(done / items.length) * 100}%` }} /></div>}
            <ul className="mt-3 space-y-1">{items.map((i) => (
              <li key={i.id} className="group flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-surface2"><input id={i.id} type="checkbox" className="size-4 accent-[var(--accent)]" checked={i.done} onChange={async (e) => { await api(`/api/prep/packing/${i.id}`, { method: "PATCH", body: { done: e.target.checked } }); refresh(); }} /><label htmlFor={i.id} className={cn("flex-1 cursor-pointer text-sm", i.done && "text-muted line-through")}>{i.label}{i.notes && <span className="block text-xs text-muted no-underline">{i.notes}</span>}</label><button aria-label={`Delete ${i.label}`} className="opacity-0 transition group-hover:opacity-100 focus:opacity-100 text-muted hover:text-bad" onClick={async () => { await api(`/api/prep/packing/${i.id}`, { method: "DELETE" }); refresh(); }}><Trash2 className="size-3.5" /></button></li>))}</ul>
            <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); await add(kind, text[kind] ?? ""); setText({ ...text, [kind]: "" }); }}><Input value={text[kind] ?? ""} onChange={(e) => setText({ ...text, [kind]: e.target.value })} placeholder={kind === "DOCUMENT" ? "Visa number, policy ref…" : "Add item…"} aria-label={`Add to ${title}`} /><Button type="submit" size="icon" aria-label="Add"><Plus className="size-4" /></Button></form>
            {!items.length && TEMPLATE[kind].length > 0 && <button className="mt-2 text-xs text-accent hover:underline" onClick={async () => { for (const l of TEMPLATE[kind]) await add(kind, l); }}>Start from a template</button>}
          </section>
        );
      })}
    </div>
  );
}
