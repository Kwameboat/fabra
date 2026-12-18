import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { MockProvider } from "./mock-provider";
import { ElimProvider } from "./providers/elim";
import { FallbackProvider } from "./providers/fallback";
import { OtapiProvider } from "./providers/otapi";
import { productSchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "./types";

const CACHE_HOURS = 6;

let provider: ProductProvider | undefined;

export function getCatalog(): ProductProvider {
  if (!provider) {
    const e = env();
    const make = (name: "mock" | "elim" | "otapi"): ProductProvider =>
      name === "elim"
        ? new ElimProvider({ baseUrl: e.ELIM_API_URL, apiKey: e.ELIM_API_KEY })
        : name === "otapi"
          ? new OtapiProvider({ baseUrl: e.OTAPI_BASE_URL, instanceKey: e.OTAPI_INSTANCE_KEY })
          : new MockProvider();
    const primary = make(e.CATALOG_PROVIDER);
    provider = e.CATALOG_FALLBACK !== "none" && e.CATALOG_FALLBACK !== e.CATALOG_PROVIDER ? new FallbackProvider(primary, make(e.CATALOG_FALLBACK)) : primary;
  }
  return provider;
}

/** Product lookup with a 6-hour Postgres cache (products_cache). */
export async function getProductCached(platform: Platform, productId: string): Promise<Product> {
  const [hit] = await db
    .select({ data: schema.productsCache.data })
    .from(schema.productsCache)
    .where(
      and(
        eq(schema.productsCache.platform, platform),
        eq(schema.productsCache.productId, productId),
        gt(schema.productsCache.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (hit) {
    const parsed = productSchema.safeParse(hit.data);
    if (parsed.success) return parsed.data;
    logger.warn({ platform, productId }, "Discarding invalid cached product");
  }

  const catalog = getCatalog();
  const product = await catalog.getProduct(platform, productId);
  const expiresAt = new Date(Date.now() + CACHE_HOURS * 3600_000);
  const { raw: _raw, ...data } = product; // raw payloads stay out of the cache to keep rows small
  await db
    .insert(schema.productsCache)
    .values({ platform, productId, provider: catalog.name, data, fetchedAt: new Date(), expiresAt })
    .onConflictDoUpdate({
      target: [schema.productsCache.platform, schema.productsCache.productId],
      set: { data, provider: catalog.name, fetchedAt: new Date(), expiresAt },
    });
  return product;
}

const SEARCH_TTL_MS = 6 * 3600_000;
const SEARCH_CACHE_MAX = 500;
const searchCache = new Map<string, { at: number; items: ProductSummary[] }>();

/**
 * Keyword search with a 6-hour in-memory cache, so repeat searches ("wig", "shoes") don't spend
 * paid catalogue API requests. Only successful, non-empty results are cached.
 */
export async function searchProductsCached(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
  const key = `${opts?.platform ?? ""}|${query.trim().toLowerCase().replace(/\s+/g, " ")}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.items;
  const items = await getCatalog().searchByText(query, opts);
  if (items.length) {
    if (searchCache.size >= SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(key, { at: Date.now(), items });
  }
  return items;
}

/** Tests only. */
export function clearSearchCache() {
  searchCache.clear();
}
