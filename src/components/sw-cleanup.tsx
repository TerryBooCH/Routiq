"use client";
import { useEffect } from "react";

/**
 * Offline support. Earlier versions installed a service worker (/sw.js) that served cached pages and kept
 * showing the old UI; that one is removed. The new worker (/sw-offline.js) only steps in when the network
 * fails, showing /offline.html with the trips this browser has saved.
 */
export function SwCleanup() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistrations().then(async (regs) => {
      for (const r of regs) {
        const url = r.active?.scriptURL ?? r.installing?.scriptURL ?? r.waiting?.scriptURL ?? "";
        if (!url.endsWith("/sw-offline.js")) await r.unregister();
      }
      await navigator.serviceWorker.register("/sw-offline.js", { scope: "/" });
    }).catch(() => {});
  }, []);
  return null;
}
