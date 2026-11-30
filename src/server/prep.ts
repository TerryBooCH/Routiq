import { z } from "zod";

const dt = z.string().refine((s) => !isNaN(Date.parse(s)), "Invalid date").nullish();
const url = z.string().url().max(500).nullish().or(z.literal(""));
const txt = (n: number) => z.string().max(n).nullish();

export const prepSchemas: Record<string, z.ZodType<any>> = {
  accommodations: z.object({ name: z.string().min(1).max(160), address: txt(300), checkIn: dt, checkOut: dt, reference: txt(100), url, cost: z.number().min(0).nullish(), currency: z.string().length(3).nullish(), notes: txt(3000) }),
  flights: z.object({ airline: txt(80), number: txt(20), origin: z.string().min(1).max(60), destination: z.string().min(1).max(60), departAt: dt, arriveAt: dt, reference: txt(100), url, notes: txt(3000) }),
  transports: z.object({ type: z.string().min(1).max(40), provider: txt(80), origin: txt(80), destination: txt(80), departAt: dt, reference: txt(100), url, notes: txt(3000) }),
  reservations: z.object({ title: z.string().min(1).max(160), at: dt, reference: txt(100), url, notes: txt(3000) }),
  packing: z.object({ label: z.string().min(1).max(200), kind: z.enum(["PACKING", "CHECKLIST", "DOCUMENT", "EMERGENCY"]).optional(), done: z.boolean().optional(), notes: txt(3000) }),
};
const dates = ["checkIn", "checkOut", "departAt", "arriveAt", "at"];
const coerce = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, dates.includes(k) && v ? new Date(v as string) : v === "" ? null : v]));
export const PREP: Record<string, { model: string; coerce: typeof coerce }> = {
  accommodations: { model: "accommodation", coerce }, flights: { model: "flight", coerce }, transports: { model: "transportBooking", coerce },
  reservations: { model: "reservation", coerce }, packing: { model: "packingItem", coerce },
};
