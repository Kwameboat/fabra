"use client";

import { useEffect } from "react";

/**
 * Registers the service worker once the page has loaded (instead of Serwist's window helper, which
 * added ~5 KB to every first load). The worker itself skips waiting and claims clients.
 */
export function ServiceWorkerRegister({ url }: { url: string }) {
  useEffect(() => {
    if (process.env.NODE_ENV === "development" || !("serviceWorker" in navigator)) return;
    const register = () => void navigator.serviceWorker.register(url, { scope: "/" }).catch(() => undefined);
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, [url]);
  return null;
}
