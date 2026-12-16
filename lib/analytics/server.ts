import "server-only";
import { logger } from "@/lib/logger";

/**
 * Server-side product events (PostHog capture API) for funnels the browser can't see reliably:
 * estimate → lead → booking, checkout → payment. Fire-and-forget with a short timeout; disabled
 * unless NEXT_PUBLIC_POSTHOG_KEY is set (so never in tests). Properties hold ids and amounts only.
 */
export function trackServer(event: string, distinctId: string | null, properties: Record<string, string | number | boolean | null> = {}) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key || process.env.NODE_ENV === "test") return;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com";
  void fetch(new URL("/i/v0/e/", host), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      event,
      distinct_id: distinctId ?? `server-${crypto.randomUUID()}`,
      properties: { ...properties, ...(distinctId ? {} : { $process_person_profile: false }) },
    }),
    signal: AbortSignal.timeout(2000),
  }).catch((err) => logger.warn({ event, err: (err as Error).message }, "analytics event not sent"));
}
