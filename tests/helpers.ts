export const BASE = process.env.TEST_BASE_URL || "http://localhost:3000";

export class Client {
  cookie = "";
  async req(method: string, path: string, body?: unknown, extra: RequestInit = {}) {
    const res = await fetch(BASE + path, {
      method, redirect: "manual", ...extra,
      headers: { ...(body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), Cookie: this.cookie, Origin: BASE, ...(extra.headers as object) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) { const kv = c.split(";")[0]; if (kv.endsWith("=")) this.cookie = ""; else this.cookie = kv; }
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  get = (p: string) => this.req("GET", p);
  post = (p: string, b?: unknown) => this.req("POST", p, b ?? {});
  patch = (p: string, b: unknown) => this.req("PATCH", p, b);
  del = (p: string, b?: unknown) => this.req("DELETE", p, b);
  put = (p: string, b: unknown) => this.req("PUT", p, b);
}

export async function newUser(prefix = "u") {
  const c = new Client();
  const email = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
  const r = await c.post("/api/auth/register", { email, name: "Test User", password: "correct-horse-battery" });
  if (r.status !== 201) throw new Error("register failed: " + r.text);
  return { c, email, password: "correct-horse-battery", id: r.json.id as string };
}
