import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { ROUTE_PAGES } from "@/lib/shipping/countries";

/** Public, indexable pages. Per-user pages (orders, quotes, estimates) are left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = env().APP_URL;
  const paths = ["/", "/ship", ...ROUTE_PAGES.map((r) => `/ship/${r.slug}`), "/ask", "/install", "/prohibited-items", "/privacy", "/terms", "/refund-policy"];
  return paths.map((p) => ({ url: new URL(p, base).toString(), changeFrequency: p.startsWith("/ship") ? "weekly" : "monthly" }));
}
