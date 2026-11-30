import { route } from "@/lib/api";
import { HttpError } from "@/lib/api";
import { BudgetError, reserve } from "@/lib/google-budget";

// The browser calls this once per interactive map initialisation so map loads are counted against the budget.
export const POST = route(async () => {
  try { await reserve("maps_loads"); } catch (e) { if (e instanceof BudgetError) throw new HttpError(429, e.message); throw e; }
  return { ok: true };
}, { limit: 120 });
