"use client";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { CATEGORY_LABEL, type Category, type CityRef, type RankedPlace, type SavedLink, type UserPick } from "@/lib/discover";
import { Check } from "@/components/fields";
import { Dialog, btnGhost, btnPrimary, btnSecondary, inputCls, labelCls } from "@/components/dialog";
import { PlacePhoto } from "./bits";

type LinkPlace = { key: string; name: string; category: Category; blurb: string; area: string; lat: number; lng: number; where: string; city: CityRef; photo: RankedPlace["photo"] };
type Result = { link: SavedLink; places: LinkPlace[]; notFound: string[]; unnamed: string[] };
type Shot = { mime: "image/jpeg"; data: string; url: string };

/** A phone screenshot is several MB; place names are still readable at 1400 px. */
async function shrink(file: File): Promise<Shot> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.82);
  return { mime: "image/jpeg", data: url.slice(url.indexOf(",") + 1), url };
}

/** Paste a TikTok / YouTube / Instagram link, check the places it names, keep the ones you want. */
export function LinkDialog({ open, onClose, city, onSaved }: { open: boolean; onClose: () => void; city: CityRef | null; onSaved: (city: CityRef | null, n: number, picksHere: UserPick[] | null) => void }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setUrl(""); setText(""); setShots([]); setMore(false); setErr(null); setRes(null); setBusy(null); } }, [open]);
  const insta = /instagram\.com/i.test(url), tiktok = /tiktok\.com/i.test(url);
  const back = (withShot: boolean) => { setRes(null); setErr(null); if (withShot) { setMore(true); requestAnimationFrame(() => file.current?.click()); } };

  const read = async () => {
    setBusy("read"); setErr(null);
    try {
      const r = await api<Result>("/api/discover/link", { body: { url: url.trim() || undefined, text: text.trim() || undefined, images: shots.length ? shots.map(({ mime, data }) => ({ mime, data })) : undefined, city } });
      setRes(r); setOn(new Set(r.places.map((p) => p.key)));
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't read it"); setMore(true); }
    finally { setBusy(null); }
  };
  const save = async () => {
    if (!res) return;
    setBusy("save"); setErr(null);
    try {
      const chosen = res.places.filter((p) => on.has(p.key));
      let here: UserPick[] | null = null;
      const groups = [...new Map(chosen.map((p) => [p.city.key, chosen.filter((x) => x.city.key === p.city.key)])).values()];
      for (const g of groups) {
        const r = await api<{ picks: UserPick[] }>("/api/discover/picks", { method: "PUT", body: { city: g[0].city, items: g.map((p) => ({ key: p.key, name: p.name, category: p.category, lat: p.lat, lng: p.lng, blurb: p.blurb, area: p.area, photo: p.photo, state: "keep", link: res.link })) } });
        if (city && g[0].city.key === city.key) here = r.picks;
      }
      onSaved(groups[0]?.[0].city ?? null, chosen.length, here);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); setBusy(null); }
  };
  const toggle = (k: string) => setOn((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const addFiles = async (fs: FileList | null) => {
    try { const xs = await Promise.all([...(fs ?? [])].slice(0, 4 - shots.length).map(shrink)); setShots((s) => [...s, ...xs].slice(0, 4)); }
    catch { setErr("That picture couldn't be opened. Try a JPG or PNG."); }
    if (file.current) file.current.value = "";
  };

  return (
    <Dialog open={open} onClose={() => { if (busy !== "save") onClose(); }} title={res ? "Places in this video" : "Add from a video"}
      footer={res
        ? <><button onClick={() => back(false)} className={btnGhost}>Back</button><button onClick={() => void save()} disabled={!on.size || !!busy} className={btnPrimary}>{busy === "save" && <Loader2 className="size-4 animate-spin" />}Keep {on.size} place{on.size === 1 ? "" : "s"}</button></>
        : <button form="link-form" type="submit" disabled={!!busy || !(url.trim() || text.trim() || shots.length)} className={btnPrimary}>{busy === "read" && <Loader2 className="size-4 animate-spin" />}{busy === "read" ? "Reading the video…" : "Find the places"}</button>}>
      {!res ? (
        <form id="link-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!busy) void read(); }}>
          <label className="block space-y-1.5"><span className={labelCls}>Video link</span>
            <input data-autofocus value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoComplete="off" placeholder="TikTok, YouTube or Instagram" className={cn(inputCls, "!outline-none")} /></label>
          {insta && <p className="text-sm text-ink/80">Instagram doesn't share captions, so also paste the caption or add a screenshot.</p>}
          {tiktok && <p className="text-sm text-ink/80">This reads the TikTok's caption. If the place names are only shown on screen, add a screenshot of them too.</p>}
          {more || insta || tiktok ? (
            <>
              <label className="block space-y-1.5"><span className={labelCls}>Caption</span><textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={8000} placeholder="Paste the caption, or any text with place names" className={cn(inputCls, "h-auto py-2.5")} /></label>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {shots.map((s, i) => <span key={i} className="relative"><img src={s.url} alt={`Screenshot ${i + 1}`} className="h-24 w-16 rounded-lg border border-line object-cover" /><button type="button" onClick={() => setShots(shots.filter((_, j) => j !== i))} aria-label={`Remove screenshot ${i + 1}`} className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-ink text-bg"><X className="size-3.5" /></button></span>)}
                </div>
                {shots.length < 4 && <button type="button" onClick={() => file.current?.click()} className={btnSecondary}><ImagePlus className="size-4" />Add a screenshot</button>}
                <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
              </div>
            </>
          ) : <button type="button" onClick={() => setMore(true)} className="text-sm font-semibold text-accent hover:underline">Add the caption or a screenshot instead</button>}
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        </form>
      ) : (
        <div className="space-y-4">
          <p className="line-clamp-2 text-sm text-muted">{res.link.title}</p>
          {res.places.length > 0 ? (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {res.places.map((p) => (
                <li key={p.key}>
                  <div onClick={() => toggle(p.key)} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-surface2/60">
                    <span onClick={(e) => e.stopPropagation()}><Check checked={on.has(p.key)} onChange={() => toggle(p.key)} label={p.name} /></span>
                    <PlacePhoto photo={p.photo} category={p.category} name={p.name} className="size-12" />
                    <span className="min-w-0 flex-1"><span className="block font-display text-lg font-bold leading-tight">{p.name}</span><span className="block truncate text-sm text-muted">{CATEGORY_LABEL[p.category]}, {p.where}</span></span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="space-y-3">
              <p>{res.link.source === "screenshot" ? "No place names could be read. Try a screenshot where the name is bigger or clearer." : "The caption doesn't name any places. If the names are shown on screen, add a screenshot of them."}</p>
              <button onClick={() => back(true)} className={btnSecondary}><ImagePlus className="size-4" />Add a screenshot</button>
            </div>
          )}
          {res.notFound.length > 0 && <p className="text-sm text-ink/80">Named, but not found on the map: {res.notFound.join(", ")}.</p>}
          {res.unnamed.length > 0 && <p className="text-sm text-ink/80">Shown without a name: {res.unnamed.join(", ")}. A screenshot of the sign can help.</p>}
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        </div>
      )}
    </Dialog>
  );
}
