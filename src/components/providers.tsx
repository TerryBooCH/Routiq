"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ToastProvider } from "@/components/ui";

export type Loc = { lat: number; lng: number; label: string; source: "gps" | "city" | "coords" | "home" | "default" };
const DEFAULT_LOC: Loc = { lat: 1.3521, lng: 103.8198, label: "Singapore", source: "default" };

type Ctx = {
  loc: Loc; radiusKm: number; setLoc: (l: Loc) => void; setRadiusKm: (r: number) => void;
  locate: () => Promise<void>; locating: boolean; gpsError: string | null;
};
const LocationCtx = createContext<Ctx>(null as never);
export const useLocation = () => useContext(LocationCtx);

function LocationProvider({ children }: { children: React.ReactNode }) {
  const [loc, setLocState] = useState<Loc>(DEFAULT_LOC);
  const [radiusKm, setRadius] = useState(5);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  useEffect(() => {
    try {
      const l = JSON.parse(localStorage.getItem("routiq.loc") || "null"); if (l && typeof l.lat === "number") setLocState(l);
      const r = Number(localStorage.getItem("routiq.radius")); if (r > 0) setRadius(r);
    } catch { /* storage unavailable */ }
  }, []);
  const setLoc = useCallback((l: Loc) => { setLocState(l); try { localStorage.setItem("routiq.loc", JSON.stringify(l)); } catch { /* ignore */ } }, []);
  const setRadiusKm = useCallback((r: number) => { setRadius(r); try { localStorage.setItem("routiq.radius", String(r)); } catch { /* ignore */ } }, []);
  const locate = useCallback(async () => {
    if (!navigator.geolocation) { setGpsError("Geolocation is not supported by this browser."); return; }
    setLocating(true); setGpsError(null);
    await new Promise<void>((resolve) => navigator.geolocation.getCurrentPosition(
      (p) => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: "Current location", source: "gps" }); resolve(); },
      (e) => { setGpsError(e.code === 1 ? "Location permission denied. Choose a city or enter coordinates instead." : "Could not determine your location."); resolve(); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    ));
    setLocating(false);
  }, [setLoc]);
  const value = useMemo(() => ({ loc, radiusKm, setLoc, setRadiusKm, locate, locating, gpsError }), [loc, radiusKm, setLoc, setRadiusKm, locate, locating, gpsError]);
  return <LocationCtx.Provider value={value}>{children}</LocationCtx.Provider>;
}

type Theme = "light" | "dark";
const ThemeCtx = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });
export const useTheme = () => useContext(ThemeCtx);

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), refetchOnWindowFocus: false } } }));
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => { setTheme((document.documentElement.dataset.theme as Theme) || "light"); }, []);
  const toggle = useCallback(() => {
    setTheme((t) => { const n = t === "light" ? "dark" : "light"; document.documentElement.dataset.theme = n; try { localStorage.setItem("routiq.theme", n); } catch { /* ignore */ } return n; });
  }, []);
  useEffect(() => { if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  return (
    <QueryClientProvider client={qc}>
      <ThemeCtx.Provider value={{ theme, toggle }}>
        <ToastProvider><LocationProvider>{children}</LocationProvider></ToastProvider>
      </ThemeCtx.Provider>
    </QueryClientProvider>
  );
}
