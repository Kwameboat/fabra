import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { saveProducts, searchCatalogue, searchKey } from "./library";
import { MockProvider } from "./mock-provider";
import { ApifyProvider } from "./providers/apify";
import { ElimProvider } from "./providers/elim";
import { FallbackProvider } from "./providers/fallback";
import { OtapiProvider } from "./providers/otapi";
import { mainPlatformFirst, productSchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "./types";

// Product details (prices for quotes) are refetched after a day; Elim re-checks the price before buying.
const CACHE_HOURS = 24;

let provider: ProductProvider | undefined;

export function getCatalog(): ProductProvider {
  if (!provider) {
    const e = env();
    const make = (name: "mock" | "elim" | "otapi" | "apify"): ProductProvider =>
      name === "apify"
        ? new ApifyProvider({ token: e.APIFY_TOKEN, actor: e.APIFY_ACTOR, actor1688: e.APIFY_1688_ACTOR, detail1688Actor: e.APIFY_1688_DETAIL_ACTOR, detailTaobaoActor: e.APIFY_TAOBAO_DETAIL_ACTOR, platform: e.APIFY_PLATFORM, maxItems: e.APIFY_MAX_ITEMS })
        : name === "elim"
        ? new ElimProvider({ baseUrl: e.ELIM_API_URL, apiKey: e.ELIM_API_KEY })
        : name === "otapi"
          ? new OtapiProvider({ baseUrl: e.OTAPI_BASE_URL, instanceKey: e.OTAPI_INSTANCE_KEY })
          : new MockProvider();
    const primary = make(e.CATALOG_PROVIDER);
    provider = e.CATALOG_FALLBACK !== "none" && e.CATALOG_FALLBACK !== e.CATALOG_PROVIDER ? new FallbackProvider(primary, make(e.CATALOG_FALLBACK)) : primary;
  }
  return provider;
}

/** Product lookup with a 24-hour Postgres cache (products_cache). Live lookups also join the FaBraH catalogue. */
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
    if (parsed.success) return withMinimumOrder(parsed.data);
    logger.warn({ platform, productId }, "Discarding invalid cached product");
  }

  const catalog = getCatalog();
  const product = withMinimumOrder(await catalog.getProduct(platform, productId));
  // Apify product pages are paid runs: keep them a week (prices are re-checked when staff buy).
  const expiresAt = new Date(Date.now() + (catalog.name === "apify" ? 7 * 24 : CACHE_HOURS) * 3600_000);
  const { raw: _raw, ...data } = product; // raw payloads stay out of the cache to keep rows small
  await db
    .insert(schema.productsCache)
    .values({ platform, productId, provider: catalog.name, data, fetchedAt: new Date(), expiresAt })
    .onConflictDoUpdate({
      target: [schema.productsCache.platform, schema.productsCache.productId],
      set: { data, provider: catalog.name, fetchedAt: new Date(), expiresAt },
    });
  if (catalog.name !== "mock") await addToCatalogue(catalog.name, product);
  return product;
}

/**
 * On 1688 the first price break starts at the minimum order. Some listings report a lower
 * minimum (often 1), so the larger of the two is used; this also fixes products cached earlier.
 */
export function withMinimumOrder(p: Product): Product {
  const first = [...p.priceTiers].sort((a, b) => a.minQty - b.minQty)[0];
  return first && first.minQty > p.moq ? { ...p, moq: first.minQty } : p;
}

/** A product opened from a pasted link joins the catalogue too, so later searches can find it. */
async function addToCatalogue(provider: string, p: Product) {
  const priceFen = Math.min(...p.variants.map((v) => v.priceFen));
  if (!p.images[0] || !Number.isFinite(priceFen) || !p.titleEn) return;
  await saveProducts(provider, [{ platform: p.platform, productId: p.productId, titleEn: p.titleEn, image: p.images[0], priceFen, moq: p.moq, sellerRating: p.sellerRating }]).catch((err: unknown) =>
    logger.warn({ err: String(err) }, "Could not add product to the catalogue"),
  );
}

const SEARCH_TTL_MS = 6 * 3600_000;
const SEARCH_CACHE_MAX = 500;
const searchCache = new Map<string, { at: number; items: ProductSummary[] }>();

/**
 * Keyword search used by the search page, the home page and the assistant. With a live catalogue
 * provider it goes through FaBraH's own catalogue (lib/catalog/library.ts), so repeat and similar
 * searches cost nothing; a 6-hour in-memory cache in front saves the database round trips too.
 * 1688 (wholesale) products are listed first, then the other marketplaces.
 */
export async function searchProductsCached(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
  const key = searchKey(query, opts?.platform);
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.items;
  const catalog = getCatalog();
  const found = catalog.name === "mock" ? await catalog.searchByText(query, opts) : await searchWithCatalogue(catalog, query, opts);
  const items = mainPlatformFirst(found);
  if (items.length) {
    if (searchCache.size >= SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(key, { at: Date.now(), items });
  }
  return items;
}

async function searchWithCatalogue(catalog: ProductProvider, query: string, opts?: { platform?: Platform }) {
  try {
    return (await searchCatalogue(catalog, query, opts)).items;
  } catch (err) {
    // Before `pnpm db:deploy` adds the catalogue tables, search the provider directly.
    const e = err as { code?: string; cause?: { code?: string } };
    if (e.code === "42P01" || e.cause?.code === "42P01") {
      logger.warn("Catalogue tables missing (run pnpm db:deploy); searching the provider directly");
      return catalog.searchByText(query, opts);
    }
    throw err;
  }
}

/** Tests only. */
export function clearSearchCache() {
  searchCache.clear();
}
