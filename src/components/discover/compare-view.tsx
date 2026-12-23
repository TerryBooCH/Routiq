"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { api, ApiError, cn } from "@/lib/client/api";
import { titleCase, type CountryRanking } from "@/lib/discover";
import { btnPrimary, btnSecondary, inputCls } from "@/components/dialog";
import { PlaceInput, PlacePhoto, TagChip } from "./bits";

const MAX = 4;

/** Which country next? Each one's top 10, and the cities you'd need to see them from. */
export function CompareView() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useMemo(() => [...new Map((params.get("c") ?? "").split(",").map((s) => titleCase(s.trim())).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()].slice(0, MAX), [params]);
  const [q, setQ] = useState("");
  const set = (xs: string[]) => router.replace(`/discover/compare${xs.length ? `?${new URLSearchParams({ c: xs.join(",") })}` : ""}`, { scroll: false });
  const add = () => { const x = titleCase(q.replace(/,/g, " ").trim()); if (x && list.length < MAX) { set([...list, x]); setQ(""); } };

  return (
    <div className="page-enter mx-auto max-w-[1240px] space-y-6 px-4 pb-12 pt-6 sm:px-8 sm:pt-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/discover" className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"><ArrowLeft className="size-4" />Discover</Link>
          <h1 className="mt-1 text-4xl sm:text-5xl">Which country next?</h1>
          <p className="mt-1.5 text-muted">Each country's top 10, and how many places you'd need to stay in to see them.</p>
        </div>
        {list.length < MAX && (
          <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <PlaceInput value={q} onChange={setQ} autoFocus={!list.length} placeholder={list.length ? "Another country" : "Japan"} aria-label="Country" className={cn(inputCls, "sm:w-56")} />
            <button type="submit" disabled={!q.trim()} className={cn(btnPrimary, "h-11 shrink-0")}><Plus className="size-4" />Add</button>
          </form>
        )}
      </header>
      {list.length === 0
        ? <p className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center text-muted">Add two or three countries you're thinking about.</p>
        : <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">{list.map((c) => <CountryCard key={c.toLowerCase()} name={c} onRemove={() => set(list.filter((x) => x !== c))} />)}</div>}
    </div>
  );
}

function CountryCard({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [r, setR] = useState<CountryRanking | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let gone = false;
    setErr(null);
    api<CountryRanking>(`/api/discover/country?${new URLSearchParams({ name })}`).then((x) => { if (!gone) setR(x); }).catch((e) => { if (!gone) { setErr(e instanceof Error ? e.message : "Something went wrong"); setRetry(!(e instanceof ApiError && e.status === 404)); } });
    return () => { gone = true; };
  }, [name, n]);
  const title = r?.name ?? name;
  const main = r?.stops.length ? [...r.stops].sort((a, b) => b.n - a.n)[0] : null;
  const cover = r?.top.find((t) => t.photo)?.photo ?? null;
  const href = (city: string) => `/discover?${new URLSearchParams({ city: `${city}, ${title}` })}`;
  return (
    <section aria-label={title} aria-busy={!r && !err} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="relative">
        <PlacePhoto photo={cover} category="sights" name={title} className="h-32 w-full !rounded-none" />
        <button onClick={onRemove} aria-label={`Remove ${title}`} className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-surface/90 text-ink shadow-sm hover:bg-surface"><X className="size-4" /></button>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div>
          <h2 className="text-3xl font-bold">{title}</h2>
          {r && r.top.length > 0 && <p className="mt-1 text-ink/80">Roughly <b className="text-ink">{r.days} days</b> for {r.top.length === 10 ? "all 10" : `these ${r.top.length}`}, from {r.stops.length} {r.stops.length === 1 ? "place" : "places"}</p>}
        </div>
        {err && <div className="py-4"><p className="text-sm font-semibold">{err}</p>{retry ? <button onClick={() => setN(n + 1)} className={cn(btnSecondary, "mt-3")}><RefreshCw className="size-4" />Try again</button> : <button onClick={onRemove} className={cn(btnSecondary, "mt-3")}><X className="size-4" />Remove</button>}</div>}
        {!r && !err && <div role="status" className="space-y-3"><p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 shrink-0 animate-spin text-accent" />Finding its top 10. The first time takes up to a minute.</p>{[0, 1, 2, 3, 4].map((i) => <span key={i} className="block h-8 animate-pulse rounded-lg bg-surface2 motion-reduce:animate-none" aria-hidden />)}</div>}
        {r && r.top.length === 0 && <p className="text-muted">Nothing found for {title}.</p>}
        {r && r.top.length > 0 && (
          <>
            <ol aria-label="Where to stay to see them" className="no-scrollbar -mx-2 flex overflow-x-auto pb-1">
              {r.stops.map((s, i) => (
                <li key={s.city} className="relative min-w-[64px] flex-1">
                  <span aria-hidden className={cn("absolute top-[14px] h-1 bg-rail", i === 0 ? "left-1/2" : "left-0", i === r.stops.length - 1 ? "right-1/2" : "right-0", r.stops.length === 1 && "hidden")} />
                  <Link href={href(s.city)} className="group flex flex-col items-center gap-1 text-center">
                    <span className="relative grid size-8 place-items-center rounded-full border-4 border-ink bg-surface font-display text-lg font-bold leading-none transition group-hover:border-accent">{s.n}</span>
                    <span className="max-w-[5.5rem] truncate text-[13px] font-semibold group-hover:text-accent">{s.city}</span>
                  </Link>
                </li>
              ))}
            </ol>
            <ol className="border-t border-line/70">
              {r.top.map((p, i) => (
                <li key={p.key} className="flex min-h-[42px] items-center gap-3 border-b border-line/70 py-1.5">
                  <span className="w-5 text-right font-display text-[19px] font-bold leading-none">{i + 1}</span>
                  <span className="min-w-0 flex-1 font-semibold leading-snug">{p.name}</span>
                  {p.tag === "Trending" && <TagChip tag={p.tag} />}
                  <span className="shrink-0 text-[13px] text-muted">{p.city}</span>
                </li>
              ))}
            </ol>
            {main && <Link href={href(main.city)} className="mt-auto inline-flex h-12 items-center justify-center rounded-xl border border-accent text-base font-bold text-accent hover:bg-accent/10">Start with {main.city}</Link>}
          </>
        )}
      </div>
    </section>
  );
}
