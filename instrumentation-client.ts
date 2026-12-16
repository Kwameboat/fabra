/**
 * Browser monitoring, loaded after the page is interactive so it never counts against the
 * first-load budget: Sentry (errors) when NEXT_PUBLIC_SENTRY_DSN is set, PostHog (product
 * analytics) when NEXT_PUBLIC_POSTHOG_KEY is set. Without them nothing is downloaded.
 */
const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;

function whenIdle(fn: () => void) {
  if (typeof window === "undefined") return;
  const run = () => ("requestIdleCallback" in window ? window.requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 2000));
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}

if (sentryDsn) {
  // Errors before Sentry loads are kept and sent once it is ready.
  const early: unknown[] = [];
  const keep = (e: ErrorEvent | PromiseRejectionEvent) => early.push("reason" in e ? e.reason : e.error);
  window.addEventListener("error", keep);
  window.addEventListener("unhandledrejection", keep);
  whenIdle(async () => {
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.init({ dsn: sentryDsn, environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT, tracesSampleRate: 0 });
      window.removeEventListener("error", keep);
      window.removeEventListener("unhandledrejection", keep);
      for (const e of early) Sentry.captureException(e);
    } catch {
      // Monitoring must never break the app.
    }
  });
}

if (posthogKey) {
  whenIdle(async () => {
    try {
      const { initAnalytics } = await import("./lib/analytics/client");
      await initAnalytics(posthogKey, process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com");
    } catch {
      // ignore
    }
  });
}
