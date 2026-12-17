import "server-only";
import { logger } from "@/lib/logger";
import { getCatalog } from "./service";
import type { ProductSummary } from "./types";

/** Popular searches behind the home page's "Trending from China" slider (top hit of each). */
export const TRENDING_QUERIES = [
  "human hair wig",
  "wireless earbuds",
  "running shoes",
  "smart watch",
  "handbag",
  "wax print fabric",
  "fast charger",
  "led strip light",
  "building blocks",
  "backpack",
] as const;

const TTL_MS = 6 * 3600_000;
let cache: { at: number; items: ProductSummary[] } | undefined;

/**
 * Trending products for the home page. Runs one catalogue search per query, keeps the top hit of
 * each, and holds the result in memory for 6 hours so live catalogue APIs see ~10 calls per
 * server per 6 h. Failures are logged and yield an empty list (the slider then hides).
 */
export async function getTrendingProducts(limit = 10): Promise<ProductSummary[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.items.slice(0, limit);
  const catalog = getCatalog();
  const results = await Promise.allSettled(TRENDING_QUERIES.map((q) => catalog.searchByText(q)));
  const seen = new Set<string>();
  const items: ProductSummary[] = [];
  for (const r of results) {
    if (r.status === "rejected") {
      logger.warn({ err: String(r.reason) }, "Trending search failed");
      continue;
    }
    const hit = r.value.find((p) => !seen.has(`${p.platform}:${p.productId}`));
    if (!hit) continue;
    seen.add(`${hit.platform}:${hit.productId}`);
    items.push(hit);
  }
  if (items.length) cache = { at: Date.now(), items };
  return items.slice(0, limit);
}
