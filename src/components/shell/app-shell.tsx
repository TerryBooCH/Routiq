"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Compass, Home, LogOut, Luggage, Menu, Moon, Plus, Settings, Sun, X } from "lucide-react";
import { api, cn } from "@/lib/client/api";
import { daysBetween, fmtRange, todayLocal } from "@/lib/itinerary";
import { usePrefs } from "@/components/prefs";
import { clearOffline, offlineUpdatedAt, saveOffline, saveOfflinePrefs } from "@/lib/client/offline";

export type NavTrip = { id: string; title: string; startDate: string | null; dayCount: number; updatedAt?: string };

function tripStatus(t: NavTrip, today: string): "now" | "soon" | "past" | "undated" {
  if (!t.startDate) return "undated";
  const from = daysBetween(today, t.startDate);
  const to = from + t.dayCount - 1;
  if (from <= 0 && to >= 0) return "now";
  return to < 0 ? "past" : "soon";
}

export function sortTrips<T extends NavTrip>(trips: T[], today: string): T[] {
  const rank = { now: 0, soon: 1, undated: 2, past: 3 } as const;
  return [...trips].sort((a, b) => {
    const ra = rank[tripStatus(a, today)], rb = rank[tripStatus(b, today)];
    if (ra !== rb) return ra - rb;
    if (a.startDate && b.startDate) return ra === 3 ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate);
    return 0;
  });
}

export function AppShell({ trips, children }: { trips: NavTrip[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayLocal()), []);
  useEffect(() => setOpen(false), [pathname]);
  useOfflineSync(trips, today);

  const nav = (
    <SidebarContent trips={today ? sortTrips(trips, today) : trips} today={today} pathname={pathname} />
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[260px_1fr] print:block">
      {/* desktop sidebar */}
      <aside className="no-print sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface md:flex">{nav}</aside>

      {/* mobile top bar + drawer */}
      <div className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur md:hidden">
        <button onClick={() => setOpen(true)} className="grid size-10 place-items-center rounded-lg hover:bg-surface2" aria-label="Open menu"><Menu className="size-5" /></button>
        <Link href="/" className="flex items-center gap-2 font-display text-lg"><Logo />Routiq</Link>
        <Link href="/trips?new=1" className="ml-auto grid size-10 place-items-center rounded-lg text-accent hover:bg-accent/10" aria-label="New trip"><Plus className="size-5" /></Link>
      </div>
      {open && (
        <div className="no-print fixed inset-0 z-40 md:hidden" role="dialog" aria-modal aria-label="Menu">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="drawer-in absolute inset-y-0 left-0 flex w-[82%] max-w-[300px] flex-col bg-surface shadow-2xl">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-3 grid size-9 place-items-center rounded-lg hover:bg-surface2" aria-label="Close menu"><X className="size-5" /></button>
            {nav}
          </aside>
        </div>
      )}

      <main className="min-w-0">{children}</main>
    </div>
  );
}

function Logo() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icons/icon.svg" alt="" className="size-8 rounded-lg dark:ring-1 dark:ring-line" />;
}

function SidebarContent({ trips, today, pathname }: { trips: NavTrip[]; today: string | null; pathname: string }) {
  const { user, prefs, setPrefs } = usePrefs();
  const item = (href: string, label: string, Icon: typeof Home, exact = false) => {
    const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link href={href} aria-current={active ? "page" : undefined}
        className={cn("relative flex h-11 items-center gap-3 rounded-xl px-3 text-[14px] sm:text-[15px] font-semibold transition", active ? "bg-surface2 text-ink font-bold before:absolute before:inset-y-2.5 before:left-0 before:w-1 before:rounded-full before:bg-sign" : "text-ink/75 hover:bg-surface2 hover:text-ink")}>
        <Icon className={cn("size-[18px]", active && "text-accent")} />{label}
      </Link>
    );
  };
  // read the applied theme after mount (the server can't know "system"), avoiding a hydration mismatch
  const [dark, setDark] = useState(prefs.theme === "dark");
  useEffect(() => { setDark(document.documentElement.dataset.theme === "dark"); }, [prefs.theme]);
  const toggleTheme = async () => {
    const next = { ...prefs, theme: dark ? "light" as const : "dark" as const };
    setPrefs(next);
    api("/api/settings", { method: "PUT", body: { prefs: { theme: next.theme } } }).catch(() => {});
  };
  const logout = async () => { clearOffline(); await api("/api/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/login"; };
  const initials = user.name.split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase() || "?";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <Link href="/" className="flex items-center gap-2.5 font-display text-lg"><Logo />Routiq</Link>
      </div>
      <div className="px-3">
        <Link href="/trips?new=1" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accentink shadow-card transition hover:brightness-110">
          <Plus className="size-4" />Plan a new trip
        </Link>
      </div>
      <nav className="mt-4 space-y-1 px-3" aria-label="Main">
        {item("/", "Home", Home, true)}
        {item("/discover", "Discover", Compass)}
        {item("/trips", "My trips", Luggage)}
        {item("/settings", "Settings", Settings)}
      </nav>

      <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="px-3 pb-1.5 text-sm font-bold text-muted">Your trips</div>
        {trips.length === 0 && <p className="px-3 py-1 text-sm text-muted">No trips yet.</p>}
        <ul className="space-y-0.5">
          {trips.slice(0, 12).map((t) => {
            const s = today ? tripStatus(t, today) : "undated";
            const active = pathname === `/trips/${t.id}`;
            return (
              <li key={t.id}>
                <Link href={`/trips/${t.id}`} aria-current={active ? "page" : undefined}
                  className={cn("group flex items-start gap-2.5 rounded-xl px-3 py-2 transition", active ? "bg-surface2" : "hover:bg-surface2/70")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", s === "now" ? "bg-good" : s === "soon" ? "bg-accent" : s === "past" ? "bg-muted/40" : "bg-line")} />
                  <span className="min-w-0">
                    <span className={cn("block truncate text-sm font-semibold", s === "past" && "text-muted")}>{t.title}</span>
                    <span className="block truncate text-xs text-muted">{fmtRange(t.startDate, t.dayCount) || `${t.dayCount} days`}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex items-center gap-2 border-t border-line p-3">
        <Link href="/settings" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1.5 hover:bg-surface2">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sage/15 text-sm font-bold text-sage">{initials}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{user.name}</span>
            <span className="block truncate text-xs text-muted">{user.email}</span>
          </span>
        </Link>
        <button onClick={toggleTheme} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink" aria-label="Toggle dark mode" title="Toggle dark mode">
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button onClick={logout} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface2 hover:text-ink" aria-label="Sign out" title="Sign out">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}

/**
 * Keep offline copies of upcoming / current trips and the most recently edited ones up to date, so they
 * open without signal (see /offline.html). Only trips whose copy is out of date are downloaded.
 */
function useOfflineSync(trips: NavTrip[], today: string | null) {
  const { prefs } = usePrefs();
  useEffect(() => { saveOfflinePrefs({ timeFormat: prefs.timeFormat, currency: prefs.currency }); }, [prefs.timeFormat, prefs.currency]);
  useEffect(() => {
    if (!today || !navigator.onLine) return;
    const soon = trips.filter((t) => t.startDate && daysBetween(today, t.startDate) + t.dayCount >= 0); // not over yet
    const want = [...new Map([...soon, ...trips.slice(0, 5)].map((t) => [t.id, t])).values()].slice(0, 12);
    const stale = want.filter((t) => !t.updatedAt || offlineUpdatedAt(t.id) !== t.updatedAt);
    let cancelled = false;
    (async () => {
      for (const t of stale) {
        if (cancelled) return;
        try {
          const p = await api<{ title: string; startDate: string | null; days: unknown; extras: unknown; updatedAt: string }>(`/api/plans/${t.id}`);
          saveOffline(t.id, p, String(p.updatedAt));
        } catch { /* try again next time */ }
      }
    })();
    return () => { cancelled = true; };
  }, [trips, today]);
}
