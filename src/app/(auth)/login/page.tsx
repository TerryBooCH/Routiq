"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/client/api";

const input = "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef(mode); modeRef.current = mode;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(null);
    const f = new FormData(e.currentTarget);
    const sent = mode;
    try {
      await api(`/api/auth/${mode}`, { body: { email: f.get("email"), password: f.get("password"), ...(mode === "register" ? { name: f.get("name") } : {}) } });
      router.replace("/"); router.refresh();
    } catch (err) {
      // switched between sign in / create account while waiting: that answer is about the other form
      if (modeRef.current === sent) setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form onSubmit={submit} className="page-enter w-full max-w-sm space-y-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="flex items-center gap-2.5 text-2xl font-bold font-display"><img src="/icons/icon.svg" alt="" className="size-9 rounded-lg" />Routiq</div>
        <div>
          <h1 className="text-3xl">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="mt-1 text-sm text-muted">{mode === "login" ? "Sign in to plan your trips." : "Plan trips day by day, hour by hour."}</p>
        </div>
        {mode === "register" && <label className="block space-y-1.5"><span className="text-sm font-semibold">Your name</span><input className={input} name="name" required autoComplete="name" /></label>}
        <label className="block space-y-1.5"><span className="text-sm font-semibold">Email</span><input className={input} name="email" type="email" required autoComplete="email" /></label>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Password</span>
          <input className={input} name="password" type="password" required minLength={mode === "register" ? 10 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          {mode === "register" && <span className="block text-xs text-muted">At least 10 characters.</span>}
        </label>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
        <button type="submit" disabled={busy} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-medium text-accentink shadow-sm transition hover:brightness-110 disabled:opacity-60">
          {busy && <Loader2 className="size-4 animate-spin" />}{mode === "login" ? "Sign in" : "Create account"}
        </button>
        <p className="text-center text-sm text-muted">
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button type="button" className="font-medium text-accent underline-offset-4 hover:underline" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(null); }}>
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </form>
    </main>
  );
}
