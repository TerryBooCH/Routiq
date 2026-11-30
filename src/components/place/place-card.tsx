"use client";
import { Bookmark, BookmarkCheck, CheckCircle2, ChevronDown, Heart, Navigation, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button } from "@/components/ui";
import { cn, fmtDist, PRICE } from "@/lib/client/api";
import { mapsDirections } from "@/lib/client/links";
import { AddToTripDialog, usePlaceActions, VisitDialog, type CardPlace } from "./actions";
import { Thumb } from "./shared";

export function ScoreBreakdown({ factors, score }: { factors: any[]; score: number }) {
  return (
    <div className="rounded-xl bg-surface2 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between"><span className="font-medium">Routiq score {score}/100</span><span className="text-muted">transparent · adjustable in Settings</span></div>
      <ul className="space-y-1.5">
        {factors.map((f) => (
          <li key={f.key}>
            <div className="flex justify-between gap-2"><span>{f.label} <span className="text-muted">({f.weight}%)</span></span><span className="tabular-nums">{f.value == null ? <span className="text-muted">unavailable</span> : `+${f.contribution.toFixed(1)}`}</span></div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent" style={{ width: `${(f.value ?? 0) * 100}%` }} /></div>
            {f.note && <div className="mt-0.5 text-[11px] text-muted">{f.note}</div>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">Missing metrics are left out and the remaining weights are renormalised — nothing is invented. Rating is Bayesian-adjusted for few reviews.</p>
    </div>
  );
}

export function PlaceCard({ place, expanded: initiallyExpanded, selected, onSelect, onHover, compact, href }: { place: CardPlace; expanded?: boolean; selected?: boolean; onSelect?: () => void; onHover?: (on: boolean) => void; compact?: boolean; href?: string }) {
  const [expanded, setExpanded] = useState(!!initiallyExpanded);
  const [visit, setVisit] = useState(false); const [trip, setTrip] = useState(false);
  const { toggleStatus } = usePlaceActions();
  const st = place.saved?.statuses ?? [];
  const saved = !!place.saved; const visited = st.includes("VISITED"); const fav = st.includes("FAVOURITE");
  const link = href ?? (place.saved ? `/places/${place.saved.id}` : undefined);
  const title = link ? <Link href={link} className="hover:text-accent">{place.name}</Link> : place.name;
  return (
    <article onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} data-testid="place-card"
      className={cn("group overflow-hidden rounded-2xl border bg-surface transition hover:shadow-card", selected ? "border-accent ring-2 ring-accent/25" : "border-line", compact ? "flex" : "flex flex-col")}>
      <div className={cn("relative shrink-0 overflow-hidden", compact ? "w-24 sm:w-28" : "aspect-[16/10]")}>
        <Thumb url={place.photoUrl} name={place.name} category={place.category} className="size-full transition duration-500 group-hover:scale-105" />
        <div className="absolute left-2 top-2 flex gap-1">
          {visited && <Badge tone="good" className="bg-good text-white"><CheckCircle2 className="size-3" />Visited</Badge>}
          {place.score != null && !compact && <Badge tone="navy" className="bg-navy/85 backdrop-blur">{Math.round(place.score)}</Badge>}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><h3 className="truncate font-display text-[17px] leading-tight">{title}</h3>
            <div className="mt-0.5 truncate text-xs text-muted">{[place.category ?? place.primaryType?.replace(/_/g, " "), place.address].filter(Boolean).join(" · ")}</div></div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {place.rating != null && <span className="inline-flex items-center gap-1 font-medium"><Star className="size-3.5 fill-accent text-accent" />{place.rating.toFixed(1)}{place.reviewCount != null && <span className="font-normal text-muted">({place.reviewCount.toLocaleString()})</span>}</span>}
          {place.notable && <span className="inline-flex items-center gap-1 font-medium text-accent" title="Has a Wikipedia/Wikidata entry — a free signal that a place is well known">★ Well known</span>}
          {place.cuisine && <span className="capitalize text-muted">{place.cuisine.split(";")[0].replace(/_/g, " ")}</span>}
          {place.priceLevel != null && <span className="text-muted">{PRICE[place.priceLevel]}</span>}
          {place.distanceM != null && <span className="text-muted">{fmtDist(place.distanceM)}</span>}
          {place.openNow != null && <span className={place.openNow ? "font-medium text-good" : "text-bad"}>{place.openNow ? "Open now" : "Closed now"}</span>}
        </div>
        {place.summary && !compact && <p className="mt-2 line-clamp-2 text-[13px] text-ink/75">{place.summary}</p>}
        {(place.saved?.tags?.length || place.tags?.length) ? <div className="mt-2 flex flex-wrap gap-1">{(place.saved?.tags ?? place.tags ?? []).slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}</div> : null}
        <div className="mt-auto flex items-center gap-1 pt-3" onClick={(e) => e.stopPropagation()}>
          <Button size="icon" variant="ghost" aria-label={saved ? "Saved" : "Save place"} aria-pressed={saved} title={saved ? "Saved" : "Save"} onClick={() => !saved && toggleStatus(place, "WANT_TO_VISIT")}>{saved ? <BookmarkCheck className="size-[18px] text-accent" /> : <Bookmark className="size-[18px]" />}</Button>
          <Button size="icon" variant="ghost" aria-label="Favourite" aria-pressed={fav} title="Favourite" onClick={() => toggleStatus(place, "FAVOURITE")}><Heart className={cn("size-[18px]", fav && "fill-accent text-accent")} /></Button>
          <Button size="icon" variant="ghost" aria-label="Mark visited" title="Log visit" onClick={() => setVisit(true)}><CheckCircle2 className={cn("size-[18px]", visited && "text-good")} /></Button>
          <a href={mapsDirections(place)} target="_blank" rel="noreferrer" aria-label="Directions (opens Google Maps)" title="Directions" className="grid h-9 w-9 place-items-center rounded-xl transition hover:bg-surface2"><Navigation className="size-[18px]" /></a>
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setTrip(true)}><Plus className="size-3.5" />Itinerary</Button>
          {place.factors && <Button size="icon" variant="ghost" aria-label="Why this rank?" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}><ChevronDown className={cn("size-4 transition", expanded && "rotate-180")} /></Button>}
        </div>
        {expanded && place.factors && <div className="mt-2" onClick={(e) => e.stopPropagation()}><ScoreBreakdown factors={place.factors} score={place.score ?? 0} /></div>}
      </div>
      <VisitDialog open={visit} onClose={() => setVisit(false)} card={place} />
      <AddToTripDialog open={trip} onClose={() => setTrip(false)} card={place} />
    </article>
  );
}

/** Maps API/saved-place DTOs to the card model. */
export const fromDiscover = (i: any): CardPlace => ({ key: i.googlePlaceId, name: i.name, category: null, primaryType: i.primaryType, rating: i.rating, reviewCount: i.reviewCount, priceLevel: i.priceLevel, distanceM: i.distanceM, openNow: i.openNow, summary: i.summary, photoUrl: i.photoUrl, score: i.score, factors: i.factors, lat: i.lat, lng: i.lng, googlePlaceId: i.googlePlaceId, address: i.address, types: i.types, saved: i.saved, source: "osm", notable: i.notable, cuisine: i.cuisine });
export const fromSaved = (p: any): CardPlace => ({ key: p.id, name: p.name, category: p.category?.name, rating: p.gRating, reviewCount: p.gReviewCount, priceLevel: p.gPriceLevel, distanceM: p.distanceM, photoUrl: p.photoUrl ?? null, lat: p.lat, lng: p.lng, googlePlaceId: p.googlePlaceId, address: p.address ?? [p.city, p.country].filter(Boolean).join(", "), types: p.gTypes, tags: p.tags, saved: { id: p.id, statuses: p.statuses, tags: p.tags, personalRating: p.personalRating }, source: "saved" });
