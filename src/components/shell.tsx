"use client";
import { BarChart3, BookOpen, Compass, Globe2, LogOut, MapPin, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Sparkles, Sun, Luggage, WifiOff, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "./providers";
import { Button, Dialog } from "./ui";
import { api, cn } from "@/lib/client/api";
import { AddPlaceDialog } from "./place/add-place";

function UsageChip() {
  const q = useQuery({ queryKey: ["g-usage"], queryFn: () => api<any>("/api/google/usage"), staleTime: 30_000, refetchInterval: 120_000 });
  if (!q.data?.configured) return null;
  const pct = Math.max(0, ...q.data.buckets.map((b: any) => b.pct));
  const tone = !q.data.enabled ? "bg-surface2 text-muted" : pct >= 100 ? "bg-bad/15 text-bad" : pct >= 70 ? "bg-warn/15 text-warn" : "bg-good/15 text-good";
  return <Link href="/settings#google" className={cn("hidden h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium sm:inline-flex", tone)} title="Google API usage vs your Routiq limits"><span className="size-1.5 rounded-full bg-current" />{q.data.enabled ? `Google ${pct}%` : "Google paused"}</Link>;
}

const NAV = [
  { href: "/", label: "Explore", icon: Compass },
  { href: "/places", label: "My Places", icon: MapPin },
  { href: "/trips", label: "My Trips", icon: Luggage },
  { href: "/map", label: "My Map", icon: Globe2 },
  { href: "/journal", label: "Travel Journal", icon: BookOpen },
  { href: "/assistant", label: "AI Assistant", icon: Sparkles },
  { href: "/stats", label: "Statistics", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];
const MOBILE_PRIMARY = ["/", "/places", "/trips", "/map", "/assistant"];
const active = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

export function Shell({ user, children }: { user: { name: string; email: string }; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);
  const [palette, setPalette] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem("routiq.nav") === "1"); } catch { /* ignore */ } }, []);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    setOffline(!navigator.onLine); window.addEventListener("online", on); window.addEventListener("offline", off);
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); } };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("keydown", key); };
  }, []);
  useEffect(() => setMore(false), [path]);
  const toggleNav = () => setCollapsed((c) => { try { localStorage.setItem("routiq.nav", c ? "0" : "1"); } catch { /* ignore */ } return !c; });
  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: {} }).catch(() => {});
    navigator.serviceWorker?.controller?.postMessage("clear-user-data");
    router.replace("/login"); router.refresh();
  }
  return (
    <div className="min-h-dvh md:flex">
      <aside className={cn("sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface/70 backdrop-blur transition-[width] duration-200 md:flex", collapsed ? "w-[72px]" : "w-[248px]")} aria-label="Primary">
        <div className={cn("flex h-16 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
          <div className="grid size-9 place-items-center rounded-xl bg-navy text-white dark:bg-accent dark:text-accentink"><Compass className="size-5" /></div>
          {!collapsed && <span className="font-display text-2xl tracking-tight">Routiq</span>}
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} title={n.label} aria-current={active(path, n.href) ? "page" : undefined}
              className={cn("group flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition", active(path, n.href) ? "bg-navy text-white dark:bg-accent dark:text-accentink" : "text-ink/70 hover:bg-surface2 hover:text-ink", collapsed && "justify-center px-0")}>
              <n.icon className="size-[18px] shrink-0" />{!collapsed && n.label}
            </Link>
          ))}
        </nav>
        <div className="space-y-1 border-t border-line p-3">
          <button onClick={() => setPalette(true)} className={cn("flex h-9 w-full items-center gap-3 rounded-xl px-3 text-sm text-muted hover:bg-surface2", collapsed && "justify-center px-0")} title="Search (Ctrl+K)">
            <Search className="size-4" />{!collapsed && <><span>Search</span><kbd className="ml-auto rounded border border-line px-1.5 text-[10px]">⌘K</kbd></>}
          </button>
          <button onClick={toggleNav} className={cn("flex h-9 w-full items-center gap-3 rounded-xl px-3 text-sm text-muted hover:bg-surface2", collapsed && "justify-center px-0")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /><span>Collapse</span></>}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-bg/85 px-4 backdrop-blur md:h-16 md:px-8">
          <Link href="/" className="flex items-center gap-2 font-display text-xl md:hidden"><Compass className="size-5 text-accent" />Routiq</Link>
          <div className="ml-auto flex items-center gap-1.5">
            <UsageChip />
            <Button variant="primary" size="sm" onClick={() => setAddOpen(true)} aria-label="Add place"><Plus className="size-4" /><span className="hidden sm:inline">Add place</span></Button>
            <Button variant="ghost" size="icon" onClick={() => setPalette(true)} aria-label="Search" className="md:hidden"><Search className="size-[18px]" /></Button>
            <Button variant="ghost" size="icon" onClick={toggle} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>{theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}</Button>
            <div className="group relative">
              <button className="grid size-9 place-items-center rounded-full bg-surface2 text-sm font-semibold" aria-label="Account menu">{user.name.slice(0, 1).toUpperCase()}</button>
              <div className="invisible absolute right-0 top-full z-40 w-56 pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                <div className="rounded-2xl border border-line bg-surface p-2 shadow-card">
                  <div className="px-3 py-2"><div className="text-sm font-medium">{user.name}</div><div className="truncate text-xs text-muted">{user.email}</div></div>
                  <Link href="/settings" className="flex h-9 items-center gap-2 rounded-lg px-3 text-sm hover:bg-surface2"><Settings className="size-4" />Settings</Link>
                  <button onClick={logout} className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm hover:bg-surface2"><LogOut className="size-4" />Sign out</button>
                </div>
              </div>
            </div>
          </div>
        </header>
        {offline && <div role="status" className="flex items-center justify-center gap-2 bg-warn/15 px-4 py-1.5 text-xs font-medium text-warn"><WifiOff className="size-3.5" />Offline — showing cached travel data. Changes need a connection.</div>}
        <main className="page-enter min-w-0 flex-1">{children}</main>
      </div>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 backdrop-blur md:hidden" aria-label="Primary mobile">
        {NAV.filter((n) => MOBILE_PRIMARY.includes(n.href)).map((n) => (
          <Link key={n.href} href={n.href} aria-current={active(path, n.href) ? "page" : undefined} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium", active(path, n.href) ? "text-accent" : "text-muted")}>
            <n.icon className="size-5" />{n.label.replace("My ", "").replace("AI ", "")}
          </Link>
        ))}
        <button onClick={() => setMore(true)} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium text-muted"><Menu className="size-5" />More</button>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <div className="grid gap-1">
          {NAV.filter((n) => !MOBILE_PRIMARY.includes(n.href)).map((n) => (
            <Link key={n.href} href={n.href} className="flex h-12 items-center gap-3 rounded-xl px-3 hover:bg-surface2"><n.icon className="size-5 text-muted" />{n.label}</Link>
          ))}
          <button onClick={logout} className="flex h-12 items-center gap-3 rounded-xl px-3 text-left hover:bg-surface2"><LogOut className="size-5 text-muted" />Sign out</button>
        </div>
      </Dialog>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <AddPlaceDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setQ(""); setSel(0); setTimeout(() => ref.current?.focus(), 30); } }, [open]);
  const places = useQuery({ queryKey: ["palette", q], enabled: open && q.length > 1, queryFn: () => api(`/api/places?q=${encodeURIComponent(q)}&pageSize=6`) });
  const pages = NAV.filter((n) => n.label.toLowerCase().includes(q.toLowerCase()));
  const items = [
    ...pages.map((p) => ({ key: p.href, label: p.label, sub: "Go to page", href: p.href, icon: <p.icon className="size-4" /> })),
    ...(places.data?.items ?? []).map((p: any) => ({ key: p.id, label: p.name, sub: [p.city, p.country].filter(Boolean).join(", ") || "Saved place", href: `/places/${p.id}`, icon: <MapPin className="size-4" /> })),
  ];
  const go = (href: string) => { onClose(); router.push(href); };
  return (
    <Dialog open={open} onClose={onClose} title="Search Routiq">
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Search places or jump to a page…" aria-label="Search"
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); } if (e.key === "Enter" && items[sel]) go(items[sel].href); }}
        className="h-11 w-full rounded-xl border border-line bg-bg px-3.5 text-sm focus:border-accent focus:outline-none" />
      <ul className="mt-3 space-y-0.5" role="listbox">
        {items.map((it, i) => (
          <li key={it.key} role="option" aria-selected={i === sel}>
            <button onClick={() => go(it.href)} onMouseEnter={() => setSel(i)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === sel && "bg-surface2")}>
              <span className="text-muted">{it.icon}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{it.label}</span><span className="block truncate text-xs text-muted">{it.sub}</span></span>
            </button>
          </li>
        ))}
        {!items.length && <li className="px-3 py-6 text-center text-sm text-muted">No matches</li>}
      </ul>
      <button className="hidden" onClick={onClose}><X /></button>
    </Dialog>
  );
}
