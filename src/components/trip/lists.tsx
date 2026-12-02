"use client";
import { useMemo, useState } from "react";
import { Loader2, MapPin, Plus, Sparkles, Store, Trash2, UtensilsCrossed, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { type List, type Shop, dayDate, fmtDay, mapsSearch, uid } from "@/lib/itinerary";
import { fmtNear } from "@/lib/geo";
import { Check, IconBtn, cell } from "@/components/fields";
import { useTrip } from "./context";
import { dayCities, foodLists, placesNear, plannedPlaces, shopsNearDay, useLocate, type PlannedPlace } from "./places";

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameFood = (a: string, b: string) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

export function ListsTab() {
  const { trip, setExtras, focus, withUndo, fareLookup } = useTrip();
  const lists = trip.extras.lists;
  const cities = useMemo(() => [...new Map(trip.days.flatMap((d) => dayCities(d.city)).map((c) => [c.toLowerCase(), c])).values()], [trip.days]);
  const missing = cities.filter((c) => !lists.some((l) => l.title.trim().toLowerCase() === c.toLowerCase()));
  const planned = useMemo(() => plannedPlaces(trip.days), [trip.days]);
  const food = useMemo(() => new Set(foodLists(trip).map((l) => l.id)), [trip]);
  const locate = useLocate();
  const [panel, setPanel] = useState<"foods" | "shops" | null>(null);

  const setList = (id: string, fn: (l: List) => List) => setExtras((x) => ({ ...x, lists: x.lists.map((l) => (l.id === id ? fn(l) : l)) }));
  const addList = (title = "") => {
    const l: List = { id: uid(), title, items: [{ id: uid(), text: "", done: false }], shops: [] };
    setExtras((x) => ({ ...x, lists: [...x.lists, l] }));
    focus(title ? `li-${l.items[0].id}` : `lt-${l.id}`);
  };
  const addForCities = () => setExtras((x) => ({ ...x, lists: [...x.lists, ...missing.map((c) => ({ id: uid(), title: c, items: [], shops: [] }))] }));
  const removeList = (l: List) => {
    withUndo(`the list “${l.title || "Untitled"}”`);
    setExtras((x) => ({ ...x, lists: x.lists.filter((y) => y.id !== l.id) }));
  };

  /** Add suggested foods to a city's list (making the list if there isn't one). */
  const generateFoods = async (city: string) => {
    const existing = lists.find((l) => l.title.trim().toLowerCase() === city.toLowerCase());
    const r = await api<{ foods: string[] }>("/api/food/foods", { method: "POST", body: { city, existing: existing?.items.map((i) => i.text).filter(Boolean) ?? [] } });
    if (!r.foods.length) return 0;
    setExtras((x) => {
      const l = x.lists.find((y) => y.title.trim().toLowerCase() === city.toLowerCase());
      const fresh = r.foods.filter((f) => !l?.items.some((i) => sameFood(i.text, f))).map((text) => ({ id: uid(), text, done: false }));
      if (!l) return { ...x, lists: [...x.lists, { id: uid(), title: city, items: fresh, shops: [] }] };
      return { ...x, lists: x.lists.map((y) => (y.id === l.id ? { ...y, items: [...y.items.filter((i) => i.text.trim()), ...fresh] } : y)) };
    });
    return r.foods.length;
  };

  /** Find popular shops for a city's foods and add them to its list. */
  const generateShops = async (l: List) => {
    const city = l.title.trim();
    const foods = l.items.map((i) => i.text.trim()).filter(Boolean).slice(0, 30);
    const near = [...new Set(trip.days.flatMap((d) => (dayCities(d.city).some((c) => c.toLowerCase() === city.toLowerCase())
      ? d.entries.flatMap((e) => (e.kind === "activity" ? e.items.map((i) => i.text.trim()).filter(Boolean) : [])) : [])))];
    const r = await api<{ shops: Shop[] }>("/api/food/shops", { method: "POST", body: { city, foods, near } });
    setList(l.id, (x) => {
      const have = x.shops ?? [];
      const add = r.shops.filter((s) => !have.some((h) => norm(h.name) === norm(s.name))).map((s) => ({ ...s, done: false }));
      return { ...x, shops: [...have, ...add] };
    });
    return r.shops.length;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg">Food &amp; lists</h2>
          <p className="text-sm text-muted">What to eat in each city, where the famous shops are and which are near your plans. Also things to buy and pack.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {fareLookup && cities.length > 0 && (
            <>
              <button onClick={() => setPanel(panel === "foods" ? null : "foods")} className={cn(btn, panel === "foods" && "ring-2 ring-accent/40")}><Sparkles className="size-4 text-accent" />Generate food lists</button>
              <button onClick={() => setPanel(panel === "shops" ? null : "shops")} className={cn(btn, panel === "shops" && "ring-2 ring-accent/40")}><Store className="size-4 text-accent" />Find popular shops</button>
            </>
          )}
          {missing.length > 0 && (
            <button onClick={addForCities} className={btn}><UtensilsCrossed className="size-4" />Add a list per city ({missing.length})</button>
          )}
          <button onClick={() => addList()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-medium text-accentink hover:brightness-110"><Plus className="size-4" />New list</button>
        </div>
      </div>

      {panel === "foods" && (
        <CityRun
          title="Generate food lists"
          hint="Adds the foods each city is known for (skipping ones already on its list). Cities without a list get one."
          cities={cities}
          preselect={(c) => { const l = lists.find((x) => x.title.trim().toLowerCase() === c.toLowerCase()); return !l || l.items.filter((i) => i.text.trim()).length < 3; }}
          action="Generate"
          run={async (c) => { const n = await generateFoods(c); return n ? `added ${n}` : "nothing new"; }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "shops" && (
        <CityRun
          title="Find popular shops"
          hint="For each food on the city's list: 1–2 of the best-known places to eat it, with branches near your plans where there's a choice. Takes up to a minute per city."
          cities={lists.filter((l) => food.has(l.id) && l.items.some((i) => i.text.trim())).map((l) => l.title.trim())}
          preselect={(c) => !(lists.find((x) => x.title.trim() === c)?.shops?.length)}
          action="Find shops"
          empty="Make a food list first (one per city, named after the city)."
          run={async (c) => { const l = lists.find((x) => x.title.trim() === c); if (!l) return "no list"; const n = await generateShops(l); return `${n} shop${n === 1 ? "" : "s"}`; }}
          after={() => void locate.run()}
          onClose={() => setPanel(null)}
        />
      )}

      <NearYourPlans planned={planned} locate={locate} />

      {lists.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">No lists yet.</div>
      ) : (
        <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4">
          {lists.map((l) => <ListCard key={l.id} l={l} isFood={food.has(l.id)} planned={planned} setList={setList} removeList={removeList} suggest={fareLookup && food.has(l.id) ? () => generateFoods(l.title.trim()) : undefined} />)}
        </div>
      )}
    </div>
  );
}

const btn = "inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface2";

/** Pick cities, then run an action for each one in turn, showing how each went. */
function CityRun({ title, hint, cities, preselect, action, run, after, onClose, empty }: {
  title: string; hint: string; cities: string[]; preselect: (c: string) => boolean; action: string;
  run: (city: string) => Promise<string>; after?: () => void; onClose: () => void; empty?: string;
}) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(cities.filter(preselect)));
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    for (const c of cities.filter((x) => sel.has(x))) {
      setStatus((s) => ({ ...s, [c]: "…" }));
      try { const r = await run(c); setStatus((s) => ({ ...s, [c]: r })); }
      catch (e) { setStatus((s) => ({ ...s, [c]: e instanceof Error ? e.message : "failed" })); }
    }
    setBusy(false);
    after?.();
  };
  return (
    <section className="rounded-2xl border border-accent/30 bg-surface p-4 shadow-card">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1"><h3 className="font-semibold">{title}</h3><p className="text-xs text-muted">{hint}</p></div>
        <IconBtn label="Close" onClick={onClose}><X className="size-4" /></IconBtn>
      </div>
      {cities.length === 0 ? <p className="mt-3 text-sm text-muted">{empty ?? "No cities in this trip yet."}</p> : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {cities.map((c) => (
              <label key={c} className={cn("inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm", sel.has(c) ? "border-accent bg-accent/10" : "border-line")}>
                <input type="checkbox" className="accent-[var(--color-accent)]" checked={sel.has(c)} disabled={busy}
                  onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(c); else n.delete(c); return n; })} />
                {c}
                {status[c] && <span className={cn("text-xs", status[c] === "…" ? "text-muted" : /fail|couldn|limit|key/i.test(status[c]) ? "text-bad" : "text-good")}>{status[c] === "…" ? <Loader2 className="inline size-3 animate-spin" /> : status[c]}</span>}
              </label>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button onClick={() => void go()} disabled={busy || sel.size === 0} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-bold text-accentink disabled:opacity-60">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{busy ? "Working…" : `${action} (${sel.size})`}
            </button>
            <button onClick={() => setSel(new Set(sel.size === cities.length ? [] : cities))} disabled={busy} className="text-xs font-semibold text-muted hover:text-ink">{sel.size === cities.length ? "None" : "All"}</button>
          </div>
        </>
      )}
    </section>
  );
}

/** By day: famous food shops near the places you're visiting, and which meal they suit. */
function NearYourPlans({ planned, locate }: { planned: PlannedPlace[]; locate: ReturnType<typeof useLocate> }) {
  const { trip } = useTrip();
  const shops = trip.extras.lists.flatMap((l) => l.shops ?? []);
  if (!shops.length) return null;
  const days = trip.days.map((d, i) => ({ d, i, near: shopsNearDay(trip, i, planned) })).filter((x) => x.near.length);
  const unlocated = locate.missing.length;
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold"><UtensilsCrossed className="size-4 text-[#f29900]" />Popular food near your plans</h3>
        {locate.state ? <span className="text-xs text-muted"><Loader2 className="mr-1 inline size-3 animate-spin" />Putting places on the map… {locate.state.done} of {locate.state.of}</span>
          : unlocated > 0 && <button onClick={() => void locate.run()} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"><MapPin className="size-3.5" />Locate {unlocated} place{unlocated === 1 ? "" : "s"} to check what&apos;s near</button>}
      </div>
      {days.length === 0 ? (
        <p className="text-sm text-muted">{planned.length ? "None of the shops are within a 20-minute walk of your planned places." : "Your places aren't on the map yet."}</p>
      ) : (
        <ul className="space-y-2.5">
          {days.map(({ d, i, near }) => (
            <li key={d.id} className="text-sm">
              <div className="text-xs font-bold text-muted">Day {i + 1} · {fmtDay(dayDate(trip.startDate, i), { weekday: "short", day: "numeric", month: "short" })} · {d.city}</div>
              <ul className="mt-0.5 space-y-0.5">
                {near.slice(0, 5).map(({ shop, near: n }) => (
                  <li key={shop.id}>
                    <a href={mapsSearch([shop.name, shop.address || shop.area].filter(Boolean).join(", "))} target="_blank" rel="noreferrer" className="font-semibold hover:underline">{shop.name}</a>
                    <span className="text-muted"> ({shop.food}) · {fmtNear(n.km)} from {n.place.name}</span>
                    {n.place.meal && <span className="ml-1 rounded-full bg-[#f29900]/15 px-2 py-0.5 text-[11px] font-bold text-[#b06f00]">{n.place.meal}</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ListCard({ l, isFood, planned, setList, removeList, suggest }: {
  l: List; isFood: boolean; planned: PlannedPlace[];
  setList: (id: string, fn: (l: List) => List) => void; removeList: (l: List) => void; suggest?: () => Promise<number>;
}) {
  const { focus, withUndo } = useTrip();
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const done = l.items.filter((i) => i.done && i.text.trim()).length;
  const total = l.items.filter((i) => i.text.trim()).length;
  const shops = l.shops ?? [];
  const shopsFor = (text: string) => shops.filter((s) => sameFood(s.food, text));
  const other = shops.filter((s) => !l.items.some((i) => i.text.trim() && sameFood(s.food, i.text)));
  const addItem = (after: number) => setList(l.id, (x) => {
    const it = { id: uid(), text: "", done: false }; focus(`li-${it.id}`);
    const items = x.items.slice(); items.splice(after + 1, 0, it); return { ...x, items };
  });
  const removeShop = (s: Shop) => { withUndo(`“${s.name}”`); setList(l.id, (x) => ({ ...x, shops: (x.shops ?? []).filter((y) => y.id !== s.id) })); };
  const tickShop = (s: Shop, v: boolean) => setList(l.id, (x) => ({ ...x, shops: (x.shops ?? []).map((y) => (y.id === s.id ? { ...y, done: v } : y)) }));

  return (
    <section className="group/list break-inside-avoid rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <input data-focus={`lt-${l.id}`} value={l.title} onChange={(e) => setList(l.id, (x) => ({ ...x, title: e.target.value }))} placeholder="List name" maxLength={120} aria-label="List name"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (l.items[0]) document.querySelector<HTMLElement>(`[data-focus="li-${l.items[0].id}"]`)?.focus(); else addItem(-1); } }}
          className={cn(cell, "flex-1 text-base font-semibold")} />
        {total > 0 && <span className="shrink-0 text-xs text-muted">{done}/{total}</span>}
        <IconBtn label="Delete list" onClick={() => removeList(l)} danger className="sm:opacity-0 sm:group-hover/list:opacity-100 sm:focus:opacity-100"><Trash2 className="size-3.5" /></IconBtn>
      </div>
      <ul className="space-y-0.5">
        {l.items.map((it, idx) => (
          <li key={it.id}>
            <div className="group/li flex items-center gap-2">
              <Check checked={it.done} onChange={(v) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, done: v } : y)) }))} label={it.done ? "Untick" : "Tick"} />
              <input data-focus={`li-${it.id}`} value={it.text} maxLength={300} aria-label="List item"
                onChange={(e) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, text: e.target.value } : y)) }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addItem(idx); }
                  if (e.key === "Backspace" && !it.text) {
                    e.preventDefault();
                    const prev = l.items[idx - 1]; focus(prev ? `li-${prev.id}` : `lt-${l.id}`);
                    setList(l.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }));
                  }
                }}
                className={cn(cell, "flex-1 text-sm", it.done && "text-muted line-through")} />
              <IconBtn label="Remove item" onClick={() => { if (it.text.trim()) withUndo(`“${it.text.trim()}”`); setList(l.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) })); }} className="opacity-0 group-hover/li:opacity-100 focus:opacity-100"><X className="size-3.5" /></IconBtn>
            </div>
            {isFood && it.text.trim() && shopsFor(it.text).length > 0 && (
              <ul className="mb-1 ml-7 space-y-0.5 border-l-2 border-[#f29900]/30 pl-2">
                {shopsFor(it.text).map((s) => <ShopRow key={s.id} s={s} planned={planned} onTick={(v) => tickShop(s, v)} onRemove={() => removeShop(s)} />)}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <button onClick={() => addItem(l.items.length - 1)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface2 hover:text-ink"><Plus className="size-3" />Add item</button>
        {suggest && (
          <button disabled={!!suggesting && suggesting !== "done"} onClick={async () => {
            setSuggesting("…");
            try { const n = await suggest(); setSuggesting(n ? `Added ${n}` : "Nothing new"); } catch (e) { setSuggesting(e instanceof Error ? e.message : "Failed"); }
            setTimeout(() => setSuggesting(null), 5000);
          }} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface2 hover:text-ink">
            {suggesting === "…" ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}{suggesting && suggesting !== "…" ? suggesting : "Suggest foods"}
          </button>
        )}
      </div>
      {other.length > 0 && (
        <div className="mt-2">
          <div className="text-xs font-bold text-muted">More shops</div>
          <ul className="space-y-0.5">{other.map((s) => <ShopRow key={s.id} s={s} planned={planned} onTick={(v) => tickShop(s, v)} onRemove={() => removeShop(s)} showFood />)}</ul>
        </div>
      )}
    </section>
  );
}

function ShopRow({ s, planned, onTick, onRemove, showFood }: { s: Shop; planned: PlannedPlace[]; onTick: (v: boolean) => void; onRemove: () => void; showFood?: boolean }) {
  const { trip } = useTrip();
  const near = placesNear(s, planned)[0];
  const tip = [s.address, s.hours && `Open ${s.hours}`, s.note].filter(Boolean).join("\n");
  return (
    <li className="group/shop flex items-start gap-1.5 text-xs leading-snug">
      <input type="checkbox" checked={s.done} onChange={(e) => onTick(e.target.checked)} aria-label={s.done ? "Not been yet" : "Been there"} className="mt-0.5 accent-[#f29900]" />
      <span className="min-w-0 flex-1" title={tip || undefined}>
        <a href={mapsSearch([s.name, s.address || s.area].filter(Boolean).join(", "))} target="_blank" rel="noreferrer" className={cn("font-semibold text-ink hover:underline", s.done && "text-muted line-through")}>{s.name}</a>
        {showFood && <span className="text-muted"> · {s.food}</span>}
        {s.area && <span className="text-muted"> · {s.area}</span>}
        {s.price && <span className="text-muted"> · {s.price}</span>}
        {s.note && <span className="block text-muted">{s.note}</span>}
        {near ? (
          <span className="block font-semibold text-sage">
            {fmtNear(near.km)} from {near.place.name} · Day {near.place.day + 1}{fmtDay(dayDate(trip.startDate, near.place.day), { day: "numeric", month: "short" }) && ` (${fmtDay(dayDate(trip.startDate, near.place.day), { day: "numeric", month: "short" })})`}
            {near.place.meal && <> · {near.place.meal}</>}
          </span>
        ) : s.geo && planned.length ? <span className="block text-muted">Not near your planned places</span> : null}
      </span>
      <button onClick={onRemove} aria-label={`Remove ${s.name}`} className="opacity-0 text-muted hover:text-bad group-hover/shop:opacity-100 focus:opacity-100"><X className="size-3" /></button>
    </li>
  );
}
