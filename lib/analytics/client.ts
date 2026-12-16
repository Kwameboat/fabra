"use client";

import type { PostHog } from "posthog-js";

/**
 * Product analytics in the browser (PostHog), loaded lazily. Events tracked before it loads are
 * queued. No autocapture of clicks or inputs and no session recording: only named events and
 * page views, so no phone numbers or addresses end up in analytics.
 */
let ph: PostHog | null = null;
const queue: [string, Record<string, unknown> | undefined][] = [];

export async function initAnalytics(key: string, host: string) {
  const { default: posthog } = await import("posthog-js");
  posthog.init(key, {
    api_host: host,
    autocapture: false,
    capture_pageview: "history_change",
    disable_session_recording: true,
    person_profiles: "identified_only",
    persistence: "localStorage",
    mask_all_text: true,
  });
  ph = posthog;
  for (const [e, p] of queue.splice(0)) ph.capture(e, p);
}

export function track(event: string, props?: Record<string, unknown>) {
  if (ph) ph.capture(event, props);
  else if (queue.length < 50) queue.push([event, props]);
}
