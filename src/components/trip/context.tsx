"use client";
import { createContext, useContext } from "react";
import type { Day, Extras, TimeFormat, TravelMode } from "@/lib/itinerary";

export type TripState = { title: string; startDate: string | null; days: Day[]; extras: Extras };

export type TripCtx = {
  trip: TripState;
  setDays: (fn: (d: Day[]) => Day[]) => void;
  setExtras: (fn: (e: Extras) => Extras) => void;
  /** change days and extras together (one undo / save step) */
  setTrip: (fn: (t: TripState) => TripState) => void;
  fmt: TimeFormat;
  cur: string;
  showGaps: boolean;
  defaultMode: TravelMode;
  /** server can look adult fares up online (GEMINI_API_KEY set) */
  fareLookup: boolean;
  /** focus the element with data-focus=key after the next render */
  focus: (key: string) => void;
  goToDay: (index: number) => void;
  /** call right before removing something, e.g. withUndo("Day 3"): shows "Removed Day 3 · Undo" */
  withUndo: (label: string) => void;
};
export const TripContext = createContext<TripCtx>(null as never);
export const useTrip = () => useContext(TripContext);

export const move = <T,>(arr: T[], from: number, to: number) => {
  if (to < 0 || to >= arr.length || from === to) return arr;
  const a = arr.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
};
