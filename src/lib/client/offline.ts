/**
 * Offline copies of trips, kept in this browser's localStorage so /offline.html can show them read-only
 * when there's no signal. Refreshed whenever a trip is opened or saved, and in the background for
 * upcoming trips. Cleared on sign-out.
 */
const INDEX = "routiq:offline:index";
const KEY = (id: string) => `routiq:offline:trip:${id}`;
const PREFS = "routiq:offline:prefs";
const MAX_TRIPS = 15;

type Meta = { id: string; title: string; startDate: string | null; updatedAt: string; savedAt: string };

function readIndex(): Meta[] {
  try { const j = JSON.parse(localStorage.getItem(INDEX) || "[]"); return Array.isArray(j) ? j : []; } catch { return []; }
}

export function saveOffline(id: string, trip: { title: string; startDate: string | null; days: unknown; extras: unknown }, updatedAt: string) {
  try {
    const meta: Meta = { id, title: trip.title || "Untitled trip", startDate: trip.startDate, updatedAt, savedAt: new Date().toISOString() };
    localStorage.setItem(KEY(id), JSON.stringify({ ...trip, id, updatedAt }));
    const idx = [meta, ...readIndex().filter((m) => m.id !== id)];
    // keep the most recent ones; drop the rest
    for (const old of idx.slice(MAX_TRIPS)) localStorage.removeItem(KEY(old.id));
    localStorage.setItem(INDEX, JSON.stringify(idx.slice(0, MAX_TRIPS)));
  } catch { /* storage full or blocked: offline copy is best-effort */ }
}

export function removeOffline(id: string) {
  try { localStorage.removeItem(KEY(id)); localStorage.setItem(INDEX, JSON.stringify(readIndex().filter((m) => m.id !== id))); } catch { /* ignore */ }
}

export function saveOfflinePrefs(p: { timeFormat: string; currency: string }) {
  try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* ignore */ }
}

export function offlineUpdatedAt(id: string): string | null {
  return readIndex().find((m) => m.id === id)?.updatedAt ?? null;
}

export function clearOffline() {
  try {
    for (const m of readIndex()) localStorage.removeItem(KEY(m.id));
    localStorage.removeItem(INDEX); localStorage.removeItem(PREFS);
  } catch { /* ignore */ }
}
