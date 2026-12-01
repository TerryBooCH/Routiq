export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message); }
}
export async function api<T = any>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal,
    keepalive: init.keepalive,
  });
  const text = await res.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) location.href = "/login";
    const msg = json?.issues?.[0] ? `${json.error}: ${json.issues[0].path} ${json.issues[0].message}` : json?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, json);
  }
  return json as T;
}
export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
