"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LogOut, Moon, Route, Sun } from "lucide-react";
import { api } from "@/lib/client/api";

export function Header({ name }: { name: string }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const toggle = () => {
    const n = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = n; setTheme(n);
    try { localStorage.setItem("routiq.theme", n); } catch { /* ignore */ }
  };
  const logout = async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/login"; };
  return (
    <header className="no-print sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-display text-lg"><Route className="size-5 text-accent" />Routiq</Link>
        <span className="flex-1" />
        <span className="hidden text-sm text-muted sm:inline">{name}</span>
        <button onClick={toggle} className="grid size-9 place-items-center rounded-lg hover:bg-surface2" aria-label="Toggle dark mode">
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button onClick={logout} className="grid size-9 place-items-center rounded-lg hover:bg-surface2" aria-label="Sign out" title="Sign out">
          <LogOut className="size-4" />
        </button>
      </div>
    </header>
  );
}
