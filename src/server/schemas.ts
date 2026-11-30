import { z } from "zod";

export const visitInput = z.object({
  visitedAt: z.string().refine((s) => !isNaN(Date.parse(s)), "Invalid date"),
  rating: z.number().int().min(1).max(5).nullish(), experience: z.string().max(10000).nullish(),
  companions: z.array(z.string().max(80)).max(20).optional(), tags: z.array(z.string().max(40)).max(20).optional(),
  spend: z.number().min(0).nullish(), currency: z.string().length(3).nullish(), highlights: z.string().max(3000).nullish(),
  remember: z.string().max(3000).nullish(), tripId: z.string().nullish(),
});

export const collectionInput = z.object({
  name: z.string().trim().min(1).max(120), description: z.string().max(2000).nullish(), notes: z.string().max(5000).nullish(),
  tags: z.array(z.string().max(40)).max(20).optional(),
});

export const expenseInput = z.object({
  tripId: z.string().nullish(), stopId: z.string().nullish(), category: z.enum(["FLIGHT", "ACCOMMODATION", "FOOD", "TRANSPORT", "ATTRACTION", "SHOPPING", "OTHER"]),
  description: z.string().trim().min(1).max(200), amount: z.number().positive().max(1e9), currency: z.string().length(3).transform((s) => s.toUpperCase()),
  spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), fxRate: z.number().positive().nullish(),
});

export const journalInput = z.object({
  title: z.string().trim().min(1).max(200), body: z.string().max(50000), entryDate: z.string().refine((s) => !isNaN(Date.parse(s))),
  tripId: z.string().nullish(), placeId: z.string().nullish(), countryCode: z.string().length(2).nullish(), tags: z.array(z.string().max(40)).max(20).optional(),
});
