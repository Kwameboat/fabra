import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
        ],
      },
    ];
  },
};

export default withSerwist(nextConfig);
