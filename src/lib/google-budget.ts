import { db } from "./db";

/**
 * Hard spending guard for Google Maps Platform.
 *
 * Every billable call is reserved in a Postgres ledger BEFORE it is made. When a bucket's daily or monthly limit is
 * reached (or the master switch is off), Routiq refuses the call itself — Google is never contacted.
 *
 * Limits are clamped to 90% of Google's published monthly FREE usage for the tightest SKU a bucket can hit, and users
 * cannot raise them beyond that clamp. Source: Google Maps Platform pricing page (Essentials 10,000 / Pro 5,000 /
 * Enterprise 1,000 free calls per SKU per month). Google can change these numbers; the authoritative backstop is to set
 * matching quotas in Google Cloud Console (see README), because this ledger only sees traffic that goes through Routiq.
 */
export type Bucket = "places_search" | "places_details" | "routes" | "matrix_elements" | "geocode" | "autocomplete" | "photos" | "maps_loads";

type Def = { label: string; hint: string; free: number; defaultMonthly: number };
export const BUCKETS: Record<Bucket, Def> = {
  places_search: { label: "Place search & nearby", hint: "Text Search / Nearby Search (ratings, hours, price → Enterprise tier, 1,000 free)", free: 1000, defaultMonthly: 600 },
  places_details: { label: "Place details", hint: "Place Details when saving a Google place (Enterprise tier, 1,000 free)", free: 1000, defaultMonthly: 600 },
  routes: { label: "Routes", hint: "Directions between stops (worst case Enterprise tier, 1,000 free)", free: 1000, defaultMonthly: 600 },
  matrix_elements: { label: "Route matrix elements", hint: "Origins × destinations used by the day optimiser (1,000 free in the worst case)", free: 1000, defaultMonthly: 500 },
  geocode: { label: "Geocoding", hint: "City / address lookup (10,000 free)", free: 10000, defaultMonthly: 2000 },
  autocomplete: { label: "Autocomplete", hint: "Search suggestions (10,000 free; currently unused by the UI)", free: 10000, defaultMonthly: 1000 },
  photos: { label: "Place photos", hint: "Google photos — off by default (1,000 free)", free: 1000, defaultMonthly: 300 },
  maps_loads: { label: "Map loads", hint: "Interactive Google map initialisations (10,000 free)", free: 10000, defaultMonthly: 3000 },
};
export const BUCKET_IDS = Object.keys(BUCKETS) as Bucket[];

export type Limits = Record<Bucket, { monthly: number; daily: number }>;
export type Settings = { enabled: boolean; limits: Limits };

const maxMonthly = (b: Bucket) => Math.floor(BUCKETS[b].free * 0.9);
const defaultDaily = (monthly: number) => Math.max(5, Math.ceil(monthly * 0.2));

export function defaultSettings(): Settings {
  const limits = {} as Limits;
  for (const b of BUCKET_IDS) limits[b] = { monthly: BUCKETS[b].defaultMonthly, daily: defaultDaily(BUCKETS[b].defaultMonthly) };
  return { enabled: true, limits };
}

/** Clamp any user-supplied settings into the safe range. */
export function sanitise(input: Partial<{ enabled: boolean; limits: Partial<Record<Bucket, Partial<{ monthly: number; daily: number }>>> }> | null | undefined): Settings {
  const s = defaultSettings();
  if (!input) return s;
  if (typeof input.enabled === "boolean") s.enabled = input.enabled;
  for (const b of BUCKET_IDS) {
    const l = input.limits?.[b];
    if (!l) continue;
    const monthly = Number.isFinite(l.monthly) ? Math.max(0, Math.min(maxMonthly(b), Math.floor(l.monthly!))) : s.limits[b].monthly;
    const daily = Number.isFinite(l.daily) ? Math.max(0, Math.min(monthly, Math.floor(l.daily!))) : Math.min(monthly, defaultDaily(monthly));
    s.limits[b] = { monthly, daily };
  }
  return s;
}

export class BudgetError extends Error {
  constructor(public reason: "disabled" | "daily" | "monthly", public bucket: Bucket, message: string) { super(message); }
}

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 7) + "-01";

export async function getSettings(): Promise<Settings> {
  const row = await db.appSetting.findUnique({ where: { key: "google" } });
  return sanitise(row?.value as never);
}
export async function saveSettings(input: Parameters<typeof sanitise>[0]): Promise<Settings> {
  const s = sanitise(input);
  await db.appSetting.upsert({ where: { key: "google" }, update: { value: s as never }, create: { key: "google", value: s as never } });
  return s;
}

/**
 * Atomically check the limits and record `units` calls. Throws BudgetError (and records a "blocked" tick) if refused.
 * A transaction-scoped advisory lock serialises concurrent reservations so limits cannot be overshot by races.
 */
export async function reserve(bucket: Bucket, units = 1): Promise<void> {
  const settings = await getSettings();
  const lim = settings.limits[bucket];
  const day = today();
  const refused = await db.$transaction(async (tx): Promise<BudgetError | null> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('routiq-google-budget'))`;
    const [m] = await tx.$queryRaw<{ n: bigint | null }[]>`SELECT COALESCE(SUM("count"),0) AS n FROM "GoogleUsage" WHERE bucket = ${bucket} AND day >= ${monthStart()}`;
    const [d] = await tx.$queryRaw<{ n: bigint | null }[]>`SELECT COALESCE(SUM("count"),0) AS n FROM "GoogleUsage" WHERE bucket = ${bucket} AND day = ${day}`;
    const month = Number(m?.n ?? 0), dayN = Number(d?.n ?? 0);
    let refuse: BudgetError | null = null;
    if (!settings.enabled) refuse = new BudgetError("disabled", bucket, "Google API calls are switched off in Settings → Google usage.");
    else if (month + units > lim.monthly) refuse = new BudgetError("monthly", bucket, `Routiq's monthly limit for ${BUCKETS[bucket].label.toLowerCase()} (${lim.monthly}) is used up. This protects you from charges; it resets next month.`);
    else if (dayN + units > lim.daily) refuse = new BudgetError("daily", bucket, `Routiq's daily limit for ${BUCKETS[bucket].label.toLowerCase()} (${lim.daily}) is used up. It resets tomorrow (UTC).`);
    if (refuse) return refuse;
    await tx.$executeRaw`INSERT INTO "GoogleUsage" (day, bucket, count, blocked) VALUES (${day}, ${bucket}, ${units}, 0) ON CONFLICT (day, bucket) DO UPDATE SET count = "GoogleUsage".count + ${units}`;
    return null;
  });
  if (refused) {
    // recorded outside the (read-only) transaction so the tick is not rolled back
    await db.$executeRaw`INSERT INTO "GoogleUsage" (day, bucket, count, blocked) VALUES (${day}, ${bucket}, 0, 1) ON CONFLICT (day, bucket) DO UPDATE SET blocked = "GoogleUsage".blocked + 1`;
    throw refused;
  }
}

export async function usageSummary() {
  const settings = await getSettings();
  const day = today();
  const rows = await db.$queryRaw<{ bucket: string; month: bigint; today: bigint; blocked: bigint }[]>`
    SELECT bucket, SUM("count") FILTER (WHERE day >= ${monthStart()}) AS month, SUM("count") FILTER (WHERE day = ${day}) AS today, SUM(blocked) FILTER (WHERE day >= ${monthStart()}) AS blocked
    FROM "GoogleUsage" WHERE day >= ${monthStart()} GROUP BY bucket`;
  const by = new Map(rows.map((r) => [r.bucket, r]));
  return {
    enabled: settings.enabled, month: day.slice(0, 7),
    buckets: BUCKET_IDS.map((b) => {
      const r = by.get(b); const used = Number(r?.month ?? 0);
      return { id: b, label: BUCKETS[b].label, hint: BUCKETS[b].hint, usedMonth: used, usedToday: Number(r?.today ?? 0), blocked: Number(r?.blocked ?? 0), monthly: settings.limits[b].monthly, daily: settings.limits[b].daily, maxMonthly: maxMonthly(b), freeCap: BUCKETS[b].free, pct: settings.limits[b].monthly ? Math.min(100, Math.round((used / settings.limits[b].monthly) * 100)) : 100 };
    }),
  };
}
