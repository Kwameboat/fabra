import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/**
 * Content Security Policy. Next's inline bootstrap scripts need 'unsafe-inline' (nonces would make
 * every page dynamic); everything else is locked to our origin plus the services we call from the
 * browser. Product photos come from marketplace CDNs, so images allow any https source.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://*.posthog.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self' ${supabaseUrl} ${supabaseUrl.replace(/^http/, "ws")} https://*.posthog.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io`.trim(),
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  // Server actions redirect to Paystack's hosted checkout.
  "form-action 'self' https://checkout.paystack.com",
].join("; ");

/** Extra hosts allowed to call Server Actions (e.g. a Codespaces demo URL behind GitHub's proxy). */
const serverActionOrigins = (process.env.SERVER_ACTIONS_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  ...(serverActionOrigins.length ? { experimental: { serverActions: { allowedOrigins: serverActionOrigins } } } : {}),
  // Cache Components is off for now: nearly every screen is per-user (auth cookies). See docs/decisions.md.
  poweredByHeader: false,
  images: {
    remotePatterns: [
      // Marketplace image CDNs (catalogue results). Extend when adding providers.
      { protocol: "https", hostname: "**.alicdn.com" },
      { protocol: "https", hostname: "**.pinduoduo.com" },
      { protocol: "https", hostname: "**.yangkeduo.com" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default withSerwist(nextConfig);
