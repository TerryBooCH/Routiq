"use client";
import { useEffect } from "react";

/** Earlier versions installed an offline service worker that cached pages and API data.
 *  It would keep serving the old UI, so remove it (and its caches) for everyone. */
export function SwCleanup() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    if ("caches" in window) caches.keys().then((ks) => ks.filter((k) => k.startsWith("routiq-")).forEach((k) => caches.delete(k))).catch(() => {});
  }, []);
  return null;
}
