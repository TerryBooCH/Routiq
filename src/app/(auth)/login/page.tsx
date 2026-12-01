"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Compass } from "lucide-react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { api } from "@/lib/client/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(null);
    const f = new FormData(e.currentTarget);
    try {
      await api(`/api/auth/${mode}`, { body: { email: f.get("email"), password: f.get("password"), ...(mode === "register" ? { name: f.get("name") } : {}) } });
      navigator.serviceWorker?.controller?.postMessage("clear-user-data");
      router.replace("/trips"); router.refresh();
    } catch (err) { setError(err); setBusy(false); }
  }
  return (
    <main className="grid min-h-dvh md:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-navy p-12 text-white md:flex md:flex-col md:justify-between">
        <div className="absolute -right-24 -top-24 size-[520px] rounded-full border border-white/10" />
        <div className="absolute -right-8 -top-8 size-[340px] rounded-full border border-white/10" />
        <div className="absolute bottom-0 left-0 size-[420px] -translate-x-1/3 translate-y-1/3 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative flex items-center gap-2.5 text-xl font-display"><Compass className="size-6 text-accent" />Routiq</div>
        <div className="relative max-w-md">
          <h1 className="text-5xl leading-[1.05]">Every place you&apos;ve loved. Every place you&apos;re going.</h1>
          <p className="mt-5 text-white/70">One private, self-hosted home for discovery, itineraries, memories and AI-assisted research.</p>
        </div>
        <p className="relative text-xs text-white/40">Self-hosted · your data stays yours</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="page-enter w-full max-w-sm space-y-5">
          <div className="md:hidden flex items-center gap-2 text-xl font-display"><Compass className="size-6 text-accent" />Routiq</div>
          <div><h2 className="text-3xl">{mode === "login" ? "Welcome back" : "Create your account"}</h2><p className="mt-1 text-sm text-muted">{mode === "login" ? "Sign in to continue planning." : "Your first account becomes the owner of this instance."}</p></div>
          {mode === "register" && <Field label="Name"><Input name="name" required autoComplete="name" /></Field>}
          <Field label="Email"><Input name="email" type="email" required autoComplete="email" /></Field>
          <Field label="Password" hint={mode === "register" ? "At least 10 characters." : undefined}><Input name="password" type="password" required minLength={mode === "register" ? 10 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} /></Field>
          <ErrorNote error={error} />
          <Button type="submit" variant="primary" className="w-full" loading={busy}>{mode === "login" ? "Sign in" : "Create account"}</Button>
          <p className="text-center text-sm text-muted">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button type="button" className="font-medium text-accent underline-offset-4 hover:underline" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(null); }}>{mode === "login" ? "Create an account" : "Sign in"}</button>
          </p>
        </form>
      </section>
    </main>
  );
}
