export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message); }
}
export async function api<T = any>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: init.body !== undefined && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
    body: init.body === undefined ? undefined : init.body instanceof FormData ? init.body : JSON.stringify(init.body),
    signal: init.signal,
  });
  const text = await res.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) location.href = "/login";
    throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`, json);
  }
  return json as T;
}
export const fmtDist = (m: number | null | undefined) => m == null ? "" : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
export const fmtMin = (min: number) => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
export const hm = (m: number) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
export const parseHM = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
export const PRICE = ["Free", "$", "$$", "$$$", "$$$$"];
export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
export const STATUS_LABEL: Record<string, string> = { WANT_TO_VISIT: "Want to visit", PLANNED: "Planned", VISITED: "Visited", FAVOURITE: "Favourite", REJECTED: "Rejected" };
export const fmtDate = (d: string | Date, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
export const flag = (cc?: string | null) => cc && cc.length === 2 ? String.fromCodePoint(...cc.toUpperCase().split("").map((c) => 127397 + c.charCodeAt(0))) : "";
