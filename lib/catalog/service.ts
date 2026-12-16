import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { HttpApiProvider } from "./http-provider";
import { MockProvider } from "./mock-provider";
import { productSchema, type Platform, type Product, type ProductProvider } from "./types";

const CACHE_HOURS = 6;

let provider: ProductProvider | undefined;

export function getCatalog(): ProductProvider {
  if (!provider) {
    const e = env();
    provider =
      e.CATALOG_PROVIDER === "http"
        ? new HttpApiProvider({ baseUrl: e.CATALOG_BASE_URL, apiKey: e.CATALOG_API_KEY })
        : new MockProvider();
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
