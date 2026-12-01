import { ArrowRight, Bus, CableCar, Car, CarTaxiFront, Footprints, Plane, Ship, TrainFront, TrainFrontTunnel, TramFront, type LucideIcon } from "lucide-react";
import type { TravelMode } from "@/lib/itinerary";

const ICONS: Record<TravelMode, LucideIcon> = {
  walk: Footprints, train: TrainFront, subway: TramFront, shinkansen: TrainFrontTunnel, bus: Bus, car: Car, taxi: CarTaxiFront,
  flight: Plane, ferry: Ship, cablecar: CableCar, other: ArrowRight,
};

export function ModeIcon({ mode, className = "size-4" }: { mode: TravelMode; className?: string }) {
  const I = ICONS[mode] ?? ArrowRight;
  return <I className={className} aria-hidden />;
}
