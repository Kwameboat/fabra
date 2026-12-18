"use client";

import { Download, Share, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "fabrah-install-dismissed";

/**
 * "Install FaBraH" card for the /install page. Android Chrome fires beforeinstallprompt, so the button opens the real
 * install sheet; iPhones get the Share > Add to Home Screen hint. Hidden once installed or dismissed.
 * `always` keeps it visible (with manual steps) on the /install page.
 */
const noop = () => () => undefined;
/** Where we are running: "server" during SSR, then the device kind (read once, never changes). */
function readEnv(): "standalone" | "dismissed" | "ios" | "other" {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  if (standalone) return "standalone";
  if (localStorage.getItem(DISMISS_KEY)) return "dismissed";
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "other";
}

export function InstallPrompt({ always = false }: { always?: boolean }) {
  const env = useSyncExternalStore(noop, readEnv, () => "server" as const);
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [done, setDone] = useState<"installed" | "dismissed" | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    const onInstalled = () => setDone("installed");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const installed = done === "installed" || env === "standalone";
  const mode =
    env === "server" || done === "dismissed" || (!always && (installed || env === "dismissed"))
      ? "hidden"
      : installed
        ? "installed"
        : evt
          ? "android"
          : env === "ios"
            ? "ios"
            : always
              ? "manual"
              : "hidden";
  if (mode === "hidden") return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setDone("dismissed");
  };
  const install = async () => {
    if (!evt) return;
    await evt.prompt();
    const { outcome } = await evt.userChoice;
    if (outcome === "accepted") setDone("installed");
  };

  return (
    <aside aria-label="Install the app" className="animate-rise flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[var(--shadow-soft)] ring-1 ring-border/70">
      {/* eslint-disable-next-line @next/next/no-img-element -- static brand mark */}
      <img src="/icons/icon-192.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-display font-bold leading-tight">
          {mode === "installed" ? "FaBraH is installed" : "Get the FaBraH app"}
        </p>
        <p className="text-sm leading-snug text-muted-foreground">
          {mode === "android"
            ? "Free. Opens from your home screen, no Play Store needed."
            : mode === "ios"
              ? <>Tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> then “Add to Home Screen”.</>
              : mode === "installed"
                ? "Open it any time from your home screen."
                : "In Chrome, tap the ⋮ menu, then “Add to Home screen” or “Install app”."}
        </p>
      </div>
      {mode === "android" ? (
        <button type="button" onClick={install} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-bold text-white">
          <Download className="size-4" aria-hidden /> Install
        </button>
      ) : null}
      {!always ? (
        <button type="button" onClick={dismiss} aria-label="Not now" className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary">
          <X className="size-5" aria-hidden />
        </button>
      ) : null}
    </aside>
  );
}
