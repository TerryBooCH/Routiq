"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Loader2, Plus, Sparkles, Store, Trash2, UtensilsCrossed, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { type List, type Shop, mapsSearch, uid } from "@/lib/itinerary";
import { Check, IconBtn, cell } from "@/components/fields";
import { useTrip } from "./context";
import { type FoodArea, type FoodCity, type FoodTown, foodLists, useFoodAreas, normPlace } from "./places";

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameFood = (a: string, b: string) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

export function ListsTab() {
  const { trip, setExtras, focus, withUndo, fareLookup } = useTrip();
  const lists = trip.extras.lists;
  // one food area per place, without overlaps: a region on the trip (Shiga) takes in the towns inside it
  const { areas, plan, checking } = useFoodAreas();
  const cities = areas.map((a) => a.title);
  /** the list for a big city or town: one named after it (any of its names) */
  const listOfPlace = (p: { names: string[] }) => lists.find((l) => { const t = normPlace(l.title); return !!t && p.names.some((n) => normPlace(n) === t); });
  const placeOfList = (l: List): FoodCity | FoodTown | undefined => { const t = normPlace(l.title); return t ? [...plan.cities, ...plan.towns].find((p) => p.names.some((n) => normPlace(n) === t)) : undefined; };
  const bigTitles = plan.cities.map((c) => c.title);
  const areaOfList = (title: string): FoodArea | undefined => { const t = normPlace(title); return t ? areas.find((a) => normPlace(a.title) === t || a.names.some((n) => normPlace(n) === t)) : undefined; };
  const listFor = (a: FoodArea) => lists.find((l) => areaOfList(l.title)?.key === a.key);
  /** the other places a food list stands for (a list named "Otsu" for the Shiga area covers Shiga and its other towns) */
  const coversFor = (l: List) => { const a = areaOfList(l.title); if (!a || listFor(a)?.id !== l.id) return undefined; const own = normPlace(l.title); return [a.title, ...a.covers].filter((n) => normPlace(n) !== own); };
  const food = useMemo(() => new Set([...foodLists(trip).map((l) => l.id), ...lists.filter((l) => areaOfList(l.title) || placeOfList(l)).map((l) => l.id)]), [trip, areas, plan]); // eslint-disable-line react-hooks/exhaustive-deps
  usePhotos(lists.filter((l) => food.has(l.id)), setExtras);
  // food items written "Name (what it is)": split into the name and its description, once
  useEffect(() => {
    const split = (t: string) => /^(.{2,}?)\s*\(([^()]{2,})\)\s*$/.exec(t.trim());
    if (!lists.some((l) => food.has(l.id) && l.items.some((i) => !i.desc && split(i.text)))) return;
    setExtras((x) => ({ ...x, lists: x.lists.map((l) => (!food.has(l.id) ? l : { ...l, items: l.items.map((i) => {
      const m = !i.desc && split(i.text);
      return m ? { ...i, text: m[1].trim(), desc: m[2].trim() } : i;
    }) })) }));
  }, [food]); // eslint-disable-line react-hooks/exhaustive-deps
  const [panel, setPanel] = useState<"foods" | "shops" | null>(null);

  const setList = (id: string, fn: (l: List) => List) => setExtras((x) => ({ ...x, lists: x.lists.map((l) => (l.id === id ? fn(l) : l)) }));
  const addList = (title = "") => {
    const l: List = { id: uid(), title, items: [{ id: uid(), text: "", done: false }], shops: [] };
    setExtras((x) => ({ ...x, lists: [...x.lists, l] }));
    focus(title ? `li-${l.items[0].id}` : `lt-${l.id}`);
  };
  // towns don't get an empty list: they only get one when they turn out to have food of their own
  const missingCities = plan.cities.filter((c) => !listOfPlace(c));
  const addForCities = () => setExtras((x) => ({ ...x, lists: [...x.lists, ...missingCities.map((c) => ({ id: uid(), title: c.title, items: [], shops: [] }))] }));
  const removeList = (l: List) => {
    withUndo(`the list “${l.title || "Untitled"}”`);
    setExtras((x) => ({ ...x, lists: x.lists.filter((y) => y.id !== l.id) }));
  };

  /**
   * Add suggested foods to a place's list (making the list if there isn't one). A big city gets only what's
   * unique to it; a town only what's really its own and rare in the big cities (often nothing: then no list).
   */
  const generateFoods = async (city: string) => {
    const town = plan.towns.find((t) => t.names.some((n) => normPlace(n) === normPlace(city)));
    const existing = town ? listOfPlace(town) : lists.find((l) => normPlace(l.title) === normPlace(city));
    const parent = town ? plan.cities.find((c) => c.key === town.parent)?.title ?? "" : "";
    // foods already on the trip's lists aren't suggested again anywhere
    const onTrip = lists.filter((l) => food.has(l.id)).flatMap((l) => l.items.map((i) => i.text)).filter(Boolean).slice(0, 200);
    const r = await api<{ foods: { name: string; desc: string; wiki: string }[] }>("/api/food/foods", {
      method: "POST",
      body: { city, existing: onTrip, scope: town ? { kind: "town", parent, bigCities: bigTitles } : { kind: "city" } },
    });
    if (!r.foods.length) return 0;
    setExtras((x) => {
      const l = (existing && x.lists.find((y) => y.id === existing.id)) ?? x.lists.find((y) => y.title.trim().toLowerCase() === city.toLowerCase());
      const fresh = r.foods.filter((f) => !l?.items.some((i) => sameFood(i.text, f.name))).map((f) => ({ id: uid(), text: f.name, desc: f.desc, wiki: f.wiki || undefined, done: false }));
      if (!l) return { ...x, lists: [...x.lists, { id: uid(), title: city, items: fresh, shops: [] }] };
      return { ...x, lists: x.lists.map((y) => (y.id === l.id ? { ...y, items: [...y.items.filter((i) => i.text.trim()), ...fresh] } : y)) };
    });
    return r.foods.length;
  };

  /** Fill in descriptions for a list's foods that don't have one. */
  const describe = async (l: List) => {
    const todo = l.items.filter((i) => i.text.trim() && !i.desc?.trim()).slice(0, 40);
    if (!todo.length) return 0;
    const r = await api<{ descs: string[] }>("/api/food/describe", { method: "POST", body: { city: l.title.trim(), foods: todo.map((i) => i.text.trim()) } });
    const byId = new Map(todo.map((i, n) => [i.id, r.descs[n] ?? ""]));
    setList(l.id, (x) => ({ ...x, items: x.items.map((i) => (byId.get(i.id) && !i.desc?.trim() ? { ...i, desc: byId.get(i.id) } : i)) }));
    return [...byId.values()].filter(Boolean).length;
  };

  /** Find popular shops for a city's foods and add them to its list. */
  const generateShops = async (l: List) => {
    const city = l.title.trim();
    const foods = l.items.map((i) => i.text.trim()).filter(Boolean).slice(0, 30);
    const r = await api<{ shops: Shop[] }>("/api/food/shops", { method: "POST", body: { city, foods } });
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
          <p className="text-sm text-muted">What to eat in each city and the famous places to eat it. Also things to buy and pack.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {fareLookup && cities.length > 0 && (
            <>
              <button onClick={() => setPanel(panel === "foods" ? null : "foods")} className={cn(btn, panel === "foods" && "ring-2 ring-accent/40")}><Sparkles className="size-4 text-accent" />Generate food lists</button>
              <button onClick={() => setPanel(panel === "shops" ? null : "shops")} className={cn(btn, panel === "shops" && "ring-2 ring-accent/40")}><Store className="size-4 text-accent" />Find popular shops</button>
            </>
          )}
          {checking ? (
            <span className="inline-flex h-10 items-center gap-1.5 px-1 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" />Checking which places belong together…</span>
          ) : missingCities.length > 0 && (
            <button onClick={addForCities} className={btn} title={missingCities.map((c) => c.title).join(", ")}><UtensilsCrossed className="size-4" />Add a list per city ({missingCities.length})</button>
          )}
          <button onClick={() => addList()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-medium text-accentink hover:brightness-110"><Plus className="size-4" />New list</button>
        </div>
      </div>

      {panel === "foods" && (
        <CityRun
          title="Generate food lists"
          hint="Big cities get only the foods unique to them. Smaller towns get a list only if they have food that's really theirs and hard to find in the big cities."
          cities={[...plan.cities.map((c) => c.title), ...plan.towns.map((t) => t.title)]}
          labelFor={(c) => (plan.towns.some((t) => t.title === c) ? <span>{c}</span> : <b>{c}</b>)}
          splitAt={plan.cities.length} splitLabel="Towns (a list only if there's something unique):"
          preselect={(c) => { const p = [...plan.cities, ...plan.towns].find((x) => x.title === c); const l = p && listOfPlace(p); return !l || l.items.filter((i) => i.text.trim()).length < 3; }}
          action="Generate"
          run={async (c) => { const n = await generateFoods(c); return n ? `added ${n}` : plan.towns.some((t) => t.title === c) ? "nothing unique" : "nothing new"; }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "shops" && (
        <CityRun
          title="Find popular shops"
          hint="For each food on the city's list: 1–2 of the best-known places to eat it. One AI request per city."
          cities={lists.filter((l) => food.has(l.id) && l.items.some((i) => i.text.trim())).map((l) => l.title.trim())}
          preselect={(c) => !(lists.find((x) => x.title.trim() === c)?.shops?.length)}
          action="Find shops"
          empty="Make a food list first (one per city, named after the city)."
          run={async (c) => { const l = lists.find((x) => x.title.trim() === c); if (!l) return "no list"; const n = await generateShops(l); return `${n} shop${n === 1 ? "" : "s"}`; }}
          onClose={() => setPanel(null)}
        />
      )}

      {lists.length === 0 && plan.cities.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">No lists yet.</div>
      ) : (() => {
        const card = (l: List, town?: FoodTown, heading?: string, wide?: boolean) => (
          <ListCard key={l.id} l={l} isFood={food.has(l.id)} covers={town ? undefined : coversFor(l)} town={town ? plan.cities.find((c) => c.key === town.parent)?.title ?? "" : undefined}
            heading={heading} wide={wide}
            setList={setList} removeList={removeList}
            suggest={fareLookup && food.has(l.id) ? () => generateFoods(l.title.trim()) : undefined} describe={fareLookup && food.has(l.id) ? describe : undefined} />
        );
        const shown = new Set<string>();
        // big cities first, each with the towns around it that have food of their own
        const sections = plan.cities.map((c) => {
          const own = listOfPlace(c);
          const towns = plan.towns.filter((t) => t.parent === c.key).map((t) => [t, listOfPlace(t)] as const).filter(([, l]) => l && !(own && l.id === own.id)) as [FoodTown, List][];
          if (own) shown.add(own.id);
          for (const [, l] of towns) shown.add(l.id);
          return { c, own, towns };
        });
        const rest = lists.filter((l) => !shown.has(l.id));
        return (
          <div className="space-y-6">
            {sections.map(({ c, own, towns }) => (
              <section key={c.key} aria-label={`Food in ${c.title}`}>
                <h3 className="mb-2 flex items-center gap-2 font-display text-xl font-bold">
                  <span className="size-3.5 rounded-full border-[3px] border-ink bg-surface" aria-hidden />{c.title}
                  {towns.length > 0 && <span className="font-sans text-xs font-medium text-muted">+ {towns.map(([t]) => t.title).join(", ")}</span>}
                </h3>
                <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {own ? card(own, undefined, `Unique to ${c.title}`, towns.length === 0 && own.items.filter((i) => i.text.trim()).length >= 4) : (
                    <button onClick={() => addList(c.title)} className="flex h-full min-h-24 items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/60 p-4 text-sm font-semibold text-muted hover:border-accent hover:text-accent">
                      <Plus className="size-4" />Start {c.title}&apos;s food list
                    </button>
                  )}
                  {towns.map(([t, l]) => card(l, t, t.title))}
                </div>
              </section>
            ))}
            {rest.length > 0 && (
              <section aria-label="Other lists">
                {sections.length > 0 && <h3 className="mb-2 font-display text-xl font-bold">Other lists</h3>}
                <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4">{rest.map((l) => card(l))}</div>
              </section>
            )}
          </div>
        );
      })()}
    </div>
  );
}

/**
 * Fetch a Wikipedia photo for food-list items that haven't been looked up yet (photo undefined).
 * Found: { url, page }; not found: null (not asked again). Network trouble: asked again next visit.
 */
function usePhotos(foodLists: List[], setExtras: ReturnType<typeof useTrip>["setExtras"]) {
  const asked = useRef(new Set<string>());
  // a request in flight still lands when more foods arrive meanwhile (only leaving the tab drops it)
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const todo = foodLists.flatMap((l) => l.items.filter((i) => i.text.trim() && i.photo === undefined && !asked.current.has(i.id)).map((i) => ({ list: l, item: i })));
  const sig = todo.map((t) => t.item.id).join(",");
  useEffect(() => {
    const batch = todo.slice(0, 30);
    if (!batch.length) return;
    for (const t of batch) asked.current.add(t.item.id);
    void (async () => {
      try {
        const r = await api<{ photos: ({ url: string; page: string } | null)[]; pending: boolean[] }>("/api/food/photos", {
          method: "POST", body: { foods: batch.map((t) => ({ name: t.item.text.trim(), wiki: t.item.wiki ?? "", city: t.list.title.trim() })) },
        });
        if (!alive.current) return;
        const got = new Map(batch.flatMap((t, n) => (r.pending[n] ? [] : [[t.item.id, r.photos[n]] as const])));
        if (got.size) setExtras((x) => ({ ...x, lists: x.lists.map((l) => ({ ...l, items: l.items.map((i) => (got.has(i.id) && i.photo === undefined ? { ...i, photo: got.get(i.id) ?? null } : i)) })) }));
      } catch { for (const t of batch) asked.current.delete(t.item.id); /* offline: try again next time the list changes or on the next visit */ }
    })();
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
}

const btn = "inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-sm font-medium hover:bg-surface2";

/** Pick cities, then run an action for each one in turn, showing how each went. */
function CityRun({ title, hint, cities, preselect, action, run, after, onClose, empty, labelFor, splitAt, splitLabel }: {
  title: string; hint: string; cities: string[]; preselect: (c: string) => boolean; action: string; labelFor?: (c: string) => React.ReactNode;
  /** a label before the chip at this index (e.g. where big cities end and towns start) */
  splitAt?: number; splitLabel?: string;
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
            {cities.map((c, k) => (
              <span key={c} className="contents">
              {splitAt != null && k === splitAt && k > 0 && <span className="basis-full pt-1 text-xs font-semibold text-muted">{splitLabel}</span>}
              <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm", sel.has(c) ? "border-accent bg-accent/10" : "border-line")}>
                <input type="checkbox" className="accent-[var(--color-accent)]" checked={sel.has(c)} disabled={busy}
                  onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(c); else n.delete(c); return n; })} />
                {labelFor ? labelFor(c) : c}
                {status[c] && <span className={cn("text-xs", status[c] === "…" ? "text-muted" : /fail|couldn|limit|key/i.test(status[c]) ? "text-bad" : /nothing/.test(status[c]) ? "text-muted" : "text-good")}>{status[c] === "…" ? <Loader2 className="inline size-3 animate-spin" /> : status[c]}</span>}
              </label>
              </span>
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

function ListCard({ l, isFood, covers, town, heading, wide, setList, removeList, suggest, describe }: {
  /** heading: shown instead of the editable list name (a city / town section names the list itself); wide: two columns of items */
  l: List; isFood: boolean; covers?: string[]; town?: string; heading?: string; wide?: boolean;
  setList: (id: string, fn: (l: List) => List) => void; removeList: (l: List) => void; suggest?: () => Promise<number>; describe?: (l: List) => Promise<number>;
}) {
  const { focus, withUndo } = useTrip();
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [describing, setDescribing] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const undescribed = l.items.filter((i) => i.text.trim() && !i.desc?.trim()).length;
  const done = l.items.filter((i) => i.done && i.text.trim()).length;
  const total = l.items.filter((i) => i.text.trim()).length;
  const shops = l.shops ?? [];
  const shopsFor = (text: string) => shops.filter((s) => sameFood(s.food, text));
  const other = shops.filter((s) => !l.items.some((i) => i.text.trim() && sameFood(s.food, i.text)));
  const addItem = (after: number) => {
    const it = { id: uid(), text: "", done: false }; focus(`li-${it.id}`);
    setList(l.id, (x) => { const items = x.items.slice(); items.splice(after + 1, 0, it); return { ...x, items }; });
  };
  const removeShop = (s: Shop) => { withUndo(`“${s.name}”`); setList(l.id, (x) => ({ ...x, shops: (x.shops ?? []).filter((y) => y.id !== s.id) })); };
  const tickShop = (s: Shop, v: boolean) => setList(l.id, (x) => ({ ...x, shops: (x.shops ?? []).map((y) => (y.id === s.id ? { ...y, done: v } : y)) }));

  return (
    <section className={cn("group/list break-inside-avoid rounded-2xl border border-line bg-surface p-4 shadow-card", wide && "sm:col-span-2")}>
      <div className="mb-2 flex items-center gap-2">
        {heading ? <h4 className="flex-1 text-base font-semibold">{heading}</h4> : <input data-focus={`lt-${l.id}`} value={l.title} onChange={(e) => setList(l.id, (x) => ({ ...x, title: e.target.value }))} placeholder="List name" maxLength={120} aria-label="List name"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (l.items[0]) document.querySelector<HTMLElement>(`[data-focus="li-${l.items[0].id}"]`)?.focus(); else addItem(-1); } }}
          className={cn(cell, "flex-1 text-base font-semibold")} />}
        {total > 0 && <span className="shrink-0 text-xs text-muted">{done}/{total}</span>}
        <IconBtn label="Delete list" onClick={() => removeList(l)} danger className="sm:opacity-0 sm:group-hover/list:opacity-100 sm:focus:opacity-100"><Trash2 className="size-3.5" /></IconBtn>
      </div>
      {isFood && town !== undefined && <p className="-mt-1.5 mb-2 text-xs text-muted">Only-here food you&apos;ll rarely find in {town || "the big cities"}</p>}
      {isFood && town === undefined && covers && covers.length > 0 && <p className="-mt-1.5 mb-2 text-xs text-muted">Also covers {covers.join(", ")}</p>}
      <ul className={cn("space-y-0.5", wide && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:space-y-0")}>
        {l.items.map((it, idx) => (
          <li key={it.id}>
            <div className={cn("group/li flex gap-2", isFood && it.text.trim() ? "items-start py-1" : "items-center")}>
              <Check checked={it.done} onChange={(v) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, done: v } : y)) }))} label={it.done ? "Untick" : "Tick"} />
              {isFood && it.text.trim() && <FoodPhoto it={it} />}
              <div className="min-w-0 flex-1">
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
                className={cn(cell, "w-full text-sm", isFood && it.text.trim() && "font-semibold", it.done && "text-muted line-through")} />
              {/* a food's description shows under its name; the chevron opens it for editing */}
              {isFood && it.desc?.trim() && !open.has(it.id) && <p className="line-clamp-2 px-[5px] text-xs leading-snug text-muted">{it.desc}</p>}
              </div>
              {isFood && it.text.trim() && (
                <button onClick={() => toggle(it.id)} aria-expanded={open.has(it.id)} aria-label={open.has(it.id) ? "Hide description" : "Show description"}
                  className={cn("grid size-6 shrink-0 place-items-center rounded-md text-muted hover:bg-surface2 hover:text-ink", !it.desc?.trim() && !open.has(it.id) && "opacity-40")}>
                  <ChevronDown className={cn("size-3.5 transition", open.has(it.id) && "rotate-180")} />
                </button>
              )}
              <IconBtn label="Remove item" onClick={() => { if (it.text.trim()) withUndo(`“${it.text.trim()}”`); setList(l.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) })); }} className="opacity-0 group-hover/li:opacity-100 focus:opacity-100"><X className="size-3.5" /></IconBtn>
            </div>
            {isFood && open.has(it.id) && (
              <textarea value={it.desc ?? ""} rows={2} maxLength={400} placeholder="What it is (short description)" aria-label={`Description of ${it.text}`}
                onChange={(e) => setList(l.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, desc: e.target.value } : y)) }))}
                className="mb-1 ml-[5.25rem] block w-[calc(100%-5.25rem)] sm:ml-[5.75rem] sm:w-[calc(100%-5.75rem)] resize-none rounded-lg border border-line bg-surface2/50 px-2 py-1 text-xs leading-snug text-muted focus:border-accent focus:text-ink focus:outline-none" />
            )}
            {isFood && it.text.trim() && shopsFor(it.text).length > 0 && (
              <ul className={cn("mb-1 space-y-0.5 border-l-2 border-[#f29900]/30 pl-2", isFood ? "ml-[5.25rem] sm:ml-[5.75rem]" : "ml-7")}>
                {shopsFor(it.text).map((s) => <ShopRow key={s.id} s={s} onTick={(v) => tickShop(s, v)} onRemove={() => removeShop(s)} />)}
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
        {describe && undescribed > 0 && (
          <button disabled={describing === "…"} onClick={async () => {
            setDescribing("…");
            try { const n = await describe(l); setDescribing(`Described ${n}`); } catch (e) { setDescribing(e instanceof Error ? e.message : "Failed"); }
            setTimeout(() => setDescribing(null), 5000);
          }} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface2 hover:text-ink">
            {describing === "…" ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}{describing && describing !== "…" ? describing : `Add descriptions (${undescribed})`}
          </button>
        )}
      </div>
      {other.length > 0 && (
        <div className="mt-2">
          <div className="text-xs font-bold text-muted">More shops</div>
          <ul className="space-y-0.5">{other.map((s) => <ShopRow key={s.id} s={s} onTick={(v) => tickShop(s, v)} onRemove={() => removeShop(s)} showFood />)}</ul>
        </div>
      )}
    </section>
  );
}

/** The dish's photo (Wikipedia), linking to its article; a plain tile while it's looked up or when there's none. */
function FoodPhoto({ it }: { it: List["items"][number] }) {
  const [broken, setBroken] = useState(false);
  const tile = "size-12 shrink-0 overflow-hidden rounded-lg bg-surface2 sm:size-14";
  if (!it.photo || broken) {
    return <span className={cn(tile, "grid place-items-center text-muted/60", it.photo === undefined && "animate-pulse")} aria-hidden><UtensilsCrossed className="size-4" /></span>;
  }
  return (
    <a href={it.photo.page} target="_blank" rel="noreferrer" title={`${it.text} (photo from Wikipedia)`} className={cn(tile, "ring-1 ring-line hover:ring-accent")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={it.photo.url} alt={it.text} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
    </a>
  );
}

function ShopRow({ s, onTick, onRemove, showFood }: { s: Shop; onTick: (v: boolean) => void; onRemove: () => void; showFood?: boolean }) {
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
      </span>
      <button onClick={onRemove} aria-label={`Remove ${s.name}`} className="opacity-0 text-muted hover:text-bad group-hover/shop:opacity-100 focus:opacity-100"><X className="size-3" /></button>
    </li>
  );
}
