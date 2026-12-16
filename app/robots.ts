import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/checkout", "/orders", "/quotes", "/cart", "/profile", "/dev", "/pay", "/receipts", "/ship/e/"] },
    sitemap: new URL("/sitemap.xml", env().APP_URL).toString(),
  };
}
