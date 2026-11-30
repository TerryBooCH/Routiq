"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Notice, Skeleton, useToast } from "@/components/ui";
import { api, cn } from "@/lib/client/api";

export function GoogleUsagePanel() {
  const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ["g-usage"], queryFn: () => api<any>("/api/google/usage") });
  const [edit, setEdit] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const save = async (body: unknown, msg: string) => { setBusy(true); try { const r = await api("/api/google/usage", { method: "PATCH", body }); qc.setQueryData(["g-usage"], { ...q.data, ...r }); qc.invalidateQueries({ queryKey: ["config"] }); toast(msg); setEdit({}); } catch (e) { toast((e as Error).message, "err"); } setBusy(false); };
  const d = q.data;
  return (
    <section id="google" className="rounded-3xl border border-line bg-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-2xl"><ShieldCheck className="size-5 text-good" />Google usage & spending guard</h2>
          <p className="mt-1 text-sm text-muted">Routiq counts every billable Google call <b>before</b> making it and refuses once a limit is reached — Google is never contacted past your limits. Limits can&apos;t be set above 90% of Google&apos;s free monthly allowance.</p></div>
        {d && <Button variant={d.enabled ? "outline" : "primary"} loading={busy} onClick={() => save({ enabled: !d.enabled }, d.enabled ? "Google calls paused" : "Google calls resumed")}>{d.enabled ? "Pause all Google calls" : "Resume Google calls"}</Button>}
      </div>
      {!d ? <Skeleton className="mt-4 h-40" /> : (
        <>
          {!d.configured && <Notice tone="info" className="mt-4">No Google server key is configured, so nothing is being spent. These counters will start moving once you add one.</Notice>}
          {!d.enabled && <Notice className="mt-4"><b>Paused.</b> Discovery, search, routing and Google maps are off. Saved data still works.</Notice>}
          <p className="mt-4 text-xs text-muted">Month {d.month} · counts reset on the 1st (UTC) · photos are {d.photosEnabled ? "ON" : "off"}</p>
          <ul className="mt-2 divide-y divide-line">
            {d.buckets.map((b: any) => (
              <li key={b.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-sm font-medium">{b.label}</div><div className="text-xs text-muted">{b.hint}</div></div>
                  <div className="flex items-center gap-2 text-sm tabular-nums"><span>{b.usedMonth} / </span>
                    <input aria-label={`${b.label} monthly limit`} type="number" min={0} max={b.maxMonthly} className="h-8 w-20 rounded-lg border border-line bg-surface px-2 text-right text-sm" value={edit[b.id] ?? b.monthly} onChange={(e) => setEdit({ ...edit, [b.id]: e.target.value })}
                      onBlur={() => edit[b.id] !== undefined && Number(edit[b.id]) !== b.monthly && save({ limits: { [b.id]: { monthly: Number(edit[b.id]) } } }, "Limit updated")} />
                    <span className="text-xs text-muted">/mo (max {b.maxMonthly})</span></div></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface2" role="progressbar" aria-valuenow={b.pct} aria-valuemin={0} aria-valuemax={100}><div className={cn("h-full rounded-full transition-all", b.pct >= 100 ? "bg-bad" : b.pct >= 70 ? "bg-warn" : "bg-good")} style={{ width: `${Math.max(2, b.pct)}%` }} /></div>
                <div className="mt-1 flex gap-3 text-xs text-muted"><span>today {b.usedToday}/{b.daily}</span>{b.blocked > 0 && <Badge tone="warn">{b.blocked} blocked this month</Badge>}</div>
              </li>
            ))}
          </ul>
          <Notice tone="info" className="mt-4 text-xs"><b>Set the same limits inside Google too.</b> This guard only sees traffic that goes through Routiq. In Google Cloud Console → <i>APIs & Services → each API → Quotas & System Limits</i>, set a daily request cap for each API you enabled, and restrict your keys. Budget alerts only email you; quotas actually stop requests.</Notice>
        </>
      )}
    </section>
  );
}
