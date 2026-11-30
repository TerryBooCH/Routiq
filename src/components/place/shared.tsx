"use client";
import { X } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, cn } from "@/lib/client/api";
import { Badge } from "@/components/ui";

export function TagInput({ value, onChange, placeholder = "Add a tag and press Enter" }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  const tags = useQuery({ queryKey: ["tags"], queryFn: () => api<{ tags: { name: string; count: number }[]; suggested: string[] }>("/api/tags"), staleTime: 60_000 });
  const suggestions = [...(tags.data?.tags.map((t) => t.name) ?? []), ...(tags.data?.suggested ?? [])].filter((t) => !value.some((v) => v.toLowerCase() === t.toLowerCase()) && t.toLowerCase().includes(text.toLowerCase())).slice(0, 8);
  const add = (t: string) => { const v = t.trim(); if (v && !value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v.slice(0, 40)]); setText(""); };
  return (
    <div>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20">
        {value.map((t) => (
          <Badge key={t} tone="accent" className="gap-1 pr-1">{t}<button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove tag ${t}`} className="rounded-full p-0.5 hover:bg-accent/20"><X className="size-3" /></button></Badge>
        ))}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={value.length ? "" : placeholder} aria-label="Add tag"
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1)); }}
          className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none" />
      </div>
      {suggestions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {suggestions.map((s) => <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-dashed border-line px-2 py-0.5 text-xs text-muted hover:border-accent hover:text-accent">+ {s}</button>)}
        </div>
      )}
    </div>
  );
}

export const catColor = (name?: string | null) => ({ Food: "#c2410c", Attraction: "#7c3aed", Nature: "#15803d", Shopping: "#db2777", Accommodation: "#0369a1", Transport: "#475569", Activity: "#ca8a04", "Historical Site": "#92400e", Photography: "#0f766e" } as Record<string, string>)[name ?? ""] ?? "#64748b";

export function Thumb({ url, name, category, className }: { url?: string | null; name: string; category?: string | null; className?: string }) {
  const [bad, setBad] = useState(false);
  const c = catColor(category);
  if (url && !bad) return <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} className={cn("object-cover", className)} />;
  return (
    <div className={cn("grid place-items-center text-white/90", className)} style={{ background: `linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 55%, #0e1e2c))` }} aria-hidden>
      <span className="font-display text-3xl opacity-80">{name.slice(0, 1).toUpperCase()}</span>
    </div>
  );
}

export type Draft = {
  name: string; lat: number; lng: number; address?: string | null; googlePlaceId?: string | null; gRating?: number | null; gReviewCount?: number | null; gPriceLevel?: number | null;
  gTypes?: string[]; gOpeningHours?: unknown; timezone?: string | null; countryCode?: string | null; country?: string | null; city?: string | null; website?: string | null;
  categoryName?: string | null; tags?: string[]; statuses?: string[]; notes?: string | null;
};
export type DupMatch = { id: string; name: string; address: string | null; reasons: string[]; distanceM?: number };
