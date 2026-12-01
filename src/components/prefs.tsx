"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Prefs } from "@/lib/prefs";

type Ctx = { prefs: Prefs; setPrefs: (p: Prefs) => void; user: { name: string; email: string }; setUser: (u: { name: string; email: string }) => void };
const PrefsCtx = createContext<Ctx>(null as never);
export const usePrefs = () => useContext(PrefsCtx);

export function applyTheme(theme: Prefs["theme"]) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  try { localStorage.setItem("routiq.theme.pref", theme); } catch { /* ignore */ }
}

export function PrefsProvider({ initial, user: initialUser, children }: { initial: Prefs; user: { name: string; email: string }; children: React.ReactNode }) {
  const [prefs, setPrefsState] = useState(initial);
  const [user, setUser] = useState(initialUser);
  const setPrefs = useCallback((p: Prefs) => { setPrefsState(p); applyTheme(p.theme); }, []);
  useEffect(() => {
    applyTheme(prefs.theme);
    if (prefs.theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [prefs.theme]);
  return <PrefsCtx.Provider value={{ prefs, setPrefs, user, setUser }}>{children}</PrefsCtx.Provider>;
}
