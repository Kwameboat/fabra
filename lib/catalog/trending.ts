import "server-only";
import { logger } from "@/lib/logger";
import { localSearch, popularProducts } from "./library";
import { getCatalog, searchProductsCached } from "./service";
import type { ProductSummary } from "./types";
import { typicalWeightKg } from "./weights";

/**
 * The home page's "Ghana best-sellers from 1688": things that sell well in Ghana, cost very
 * little on 1688 and weigh little, so shipping stays small. Each pick is a 1688 search (English is
 * translated to Chinese) with the most a piece may cost there (yuan) to count as "very cheap".
 */
export const GHANA_PICKS: { query: string; maxYuan: number }[] = [
  { query: "human hair wig", maxYuan: 400 },
  { query: "phone case", maxYuan: 10 },
  { query: "satin hair bonnet", maxYuan: 10 },
  { query: "false eyelashes", maxYuan: 10 },
  { query: "men t-shirt", maxYuan: 30 },
  { query: "ladies dress", maxYuan: 50 },
  { query: "women handbag", maxYuan: 60 },
  { query: "men jeans", maxYuan: 60 },
  { query: "slippers", maxYuan: 20 },
  { query: "sunglasses", maxYuan: 15 },
  { query: "earrings jewelry set", maxYuan: 15 },
  { query: "led strip light", maxYuan: 30 },
  { query: "makeup brush set", maxYuan: 40 },
  { query: "baby clothes", maxYuan: 30 },
  { query: "wax print fabric", maxYuan: 80 },
];
export const TRENDING_QUERIES = GHANA_PICKS.map((p) => p.query);

/** Heaviest piece (kg) that still counts as light to ship. */
export const MAX_PICK_KG = 1;

// 24 h in memory per server; failed or thin refreshes retry after an hour.
const TTL_MS = 24 * 3600_000;
const RETRY_MS = 3600_000;
/** While picks are being fetched from 1688, look again soon so they appear within minutes. */
const WARMING_RETRY_MS = 5 * 60_000;
/** Fillers (most-seen saved 1688 products) must cost at most this much to count as cheap. */
const FILLER_MAX_YUAN = 100;
let cache: { at: number; ttl: number; items: ProductSummary[] } | undefined;
let inflight: Promise<ProductSummary[]> | undefined;
let warming: Promise<void> | undefined;
let lastWarmAt = 0;

/** Best-seller products for the home page (1688, cheap, light). */
export async function getTrendingProducts(limit = GHANA_PICKS.length): Promise<ProductSummary[]> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.items.slice(0, limit);
  inflight ??= refresh().finally(() => {
    inflight = undefined;
  });
  return (await inflight).slice(0, limit);
}

/**
 * The cheapest light 1688 product under the pick's price cap, trusted suppliers first. Products
 * whose title shows they are heavy (e.g. shoes for a "slippers" search) are skipped.
 */
export function choosePick(
  items: ProductSummary[],
  pick: { maxYuan: number },
  seen: Set<string>,
): ProductSummary | undefined {
  return items
    .filter(
      (p) => p.platform === "1688" && p.priceFen <= pick.maxYuan * 100 && !seen.has(`${p.platform}:${p.productId}`),
    )
    .filter((p) => (typicalWeightKg(p.titleEn) ?? 0) <= MAX_PICK_KG)
    .sort((a, b) => Number(b.trusted ?? false) - Number(a.trusted ?? false) || a.priceFen - b.priceFen)[0];
}

async function refresh(): Promise<ProductSummary[]> {
  const paid = getCatalog().name !== "mock";
  // Home page views never wait for a paid search: they read FaBraH's saved catalogue. Picks with
  // nothing saved yet are fetched from 1688 in the background (one paid search each, at most once
  // a month per pick: lib/catalog/library.ts), and show up at the next refresh.
  const search = paid
    ? async (q: string) => (await localSearch(q, "1688")).filter((r) => r.allWords).map((r) => r.item)
    : (q: string) => searchProductsCached(q, { platform: "1688" });
  const results = await Promise.allSettled(GHANA_PICKS.map((p) => search(p.query)));
  const seen = new Set<string>();
  const items: ProductSummary[] = [];
  const missing: string[] = [];
  let failed = 0;
  results.forEach((r, i) => {
    const pick = GHANA_PICKS[i]!;
    if (r.status === "rejected") {
      failed++;
      logger.warn({ err: String(r.reason) }, "Best-seller search failed");
      return;
    }
    const hit = choosePick(r.value, pick, seen);
    if (!hit) {
      missing.push(pick.query);
      return;
    }
    seen.add(`${hit.platform}:${hit.productId}`);
    items.push(hit);
  });
  if (paid && missing.length) warm(missing);
  if (paid && items.length < GHANA_PICKS.length) {
    // Until every pick is fetched, fill the row with the most-seen cheap, light 1688 products,
    // so the row shows from the first visit after a deploy.
    for (const p of await popularProducts(GHANA_PICKS.length * 4).catch(() => [])) {
      if (items.length >= GHANA_PICKS.length) break;
      if (
        p.platform !== "1688" ||
        p.priceFen > FILLER_MAX_YUAN * 100 ||
        seen.has(`${p.platform}:${p.productId}`) ||
        (typicalWeightKg(p.titleEn) ?? 0) > MAX_PICK_KG
      )
        continue;
      seen.add(`${p.platform}:${p.productId}`);
      items.push(p);
    }
  }
  const healthy = missing.length === 0 && failed === 0;
  // Keep the last good list while retrying, rather than hiding the slider.
  const keep = !healthy && cache && cache.items.length > items.length ? cache.items : items;
  cache = { at: Date.now(), ttl: healthy ? TTL_MS : warming ? WARMING_RETRY_MS : RETRY_MS, items: keep };
  return keep;
}

/** Fetches picks from 1688 in the background, three at a time (never more than one round at once). */
function warm(queries: string[]) {
  // At most one round an hour: picks 1688 has nothing cheap for stay missing without new searches.
  if (warming || Date.now() - lastWarmAt < RETRY_MS) return;
  lastWarmAt = Date.now();
  const queue = [...queries];
  const worker = async () => {
    for (let q = queue.shift(); q; q = queue.shift()) {
      try {
        await searchProductsCached(q, { platform: "1688" });
      } catch (err) {
        logger.warn({ err: String(err), q }, "Could not fetch best-seller pick from 1688");
      }
    }
  };
  warming = Promise.all([worker(), worker(), worker()])
    .then(() => {
      // Show the fetched picks at the next home view instead of waiting for the retry timer.
      cache = undefined;
    })
    .finally(() => {
      warming = undefined;
    });
}

/** Tests only. */
export function resetTrendingCache() {
  cache = undefined;
  lastWarmAt = 0;
}

/** Tests only: waits for background fetching to finish. */
export async function trendingWarmed() {
  await warming;
}
