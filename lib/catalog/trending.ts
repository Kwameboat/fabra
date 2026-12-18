import "server-only";
import { logger } from "@/lib/logger";
import { localSearch, popularProducts } from "./library";
import { getCatalog, searchProductsCached } from "./service";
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

// 24 h: ten catalogue searches a day per server keeps a paid Elim quota (2,000/month on Individual) mostly free for customers.
const TTL_MS = 24 * 3600_000;
/** After a failed or empty refresh, wait this long before trying again (each try costs 10 requests). */
const RETRY_MS = 3600_000;
let cache: { at: number; ttl: number; items: ProductSummary[] } | undefined;
let inflight: Promise<ProductSummary[]> | undefined;

/**
 * Trending products for the home page. Runs one catalogue search per query, keeps the top hit of
 * each, and holds the result in memory for 24 hours so live catalogue APIs see ~10 calls per
 * server per day. Failed or empty refreshes are cached too (retried after an hour), and visitors
 * arriving during a refresh share it, so errors never cost 10 requests per page view.
 */
export async function getTrendingProducts(limit = 10): Promise<ProductSummary[]> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.items.slice(0, limit);
  inflight ??= refresh().finally(() => {
    inflight = undefined;
  });
  return (await inflight).slice(0, limit);
}

async function refresh(): Promise<ProductSummary[]> {
  // With a paid catalogue API the home page never pays: it shows saved products (matches for the
  // popular searches, then the most-seen products). The row fills up as customers search.
  const paid = getCatalog().name !== "mock";
  const search = paid ? async (q: string) => (await localSearch(q)).filter((r) => r.allWords).map((r) => r.item) : (q: string) => searchProductsCached(q);
  const results = await Promise.allSettled(TRENDING_QUERIES.map(search));
  const seen = new Set<string>();
  const items: ProductSummary[] = [];
  let failed = 0;
  for (const r of results) {
    if (r.status === "rejected") {
      failed++;
      logger.warn({ err: String(r.reason) }, "Trending search failed");
      continue;
    }
    const hit = r.value.find((p) => !seen.has(`${p.platform}:${p.productId}`));
    if (!hit) continue;
    seen.add(`${hit.platform}:${hit.productId}`);
    items.push(hit);
  }
  if (paid && items.length < TRENDING_QUERIES.length) {
    for (const p of await popularProducts(TRENDING_QUERIES.length * 2).catch(() => [])) {
      if (items.length >= TRENDING_QUERIES.length) break;
      if (seen.has(`${p.platform}:${p.productId}`)) continue;
      seen.add(`${p.platform}:${p.productId}`);
      items.push(p);
    }
  }
  const healthy = items.length >= TRENDING_QUERIES.length / 2 && failed === 0;
  // Keep the last good list while retrying, rather than hiding the slider.
  const keep = !healthy && cache && cache.items.length > items.length ? cache.items : items;
  cache = { at: Date.now(), ttl: healthy ? TTL_MS : RETRY_MS, items: keep };
  return keep;
}

/** Tests only. */
export function resetTrendingCache() {
  cache = undefined;
}
