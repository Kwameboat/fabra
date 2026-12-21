import "server-only";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { Platform, ProductProvider, ProductSummary } from "./types";

/** With this many products matching every search word, the catalogue answers without a paid search. */
export const LOCAL_ENOUGH = 6;
/** The same words are sent to the paid API at most once in this many days. */
export const SEARCH_MEMORY_DAYS = 30;
const MAX_RESULTS = 40;

export const searchKey = (query: string, platform?: Platform) => `${platform ?? ""}|${query.trim().toLowerCase().replace(/\s+/g, " ")}`;

export type CatalogueSearch = { items: ProductSummary[]; source: "catalogue" | "live" };

/**
 * Keyword search that builds FaBraH's own catalogue. Every product a paid search returns is saved
 * in catalog_products; later searches are answered from there when:
 *   - at least LOCAL_ENOUGH saved products match every word (so "wig" also covers "wigs", "human hair wig"), or
 *   - the same words were already sent to the paid API in the last SEARCH_MEMORY_DAYS days.
 * Otherwise one paid search runs, its products are saved, and saved matches fill up the list.
 * If the paid search fails, saved matches are returned when there are any.
 */
export async function searchCatalogue(provider: ProductProvider, query: string, opts: { platform?: Platform } = {}): Promise<CatalogueSearch> {
  const key = searchKey(query, opts.platform);
  const local = await localSearch(query, opts.platform);
  const strong = local.filter((r) => r.allWords).length;
  if (strong >= LOCAL_ENOUGH) return { items: local.map((r) => r.item), source: "catalogue" };

  const since = new Date(Date.now() - SEARCH_MEMORY_DAYS * 86_400_000);
  const [recent] = await db
    .select({ id: schema.catalogSearches.id })
    .from(schema.catalogSearches)
    .where(and(eq(schema.catalogSearches.queryKey, key), gt(schema.catalogSearches.searchedAt, since)))
    .limit(1);
  if (recent) return { items: local.map((r) => r.item), source: "catalogue" };

  let live: ProductSummary[];
  try {
    live = await provider.searchByText(query, opts);
  } catch (err) {
    if (local.length) {
      logger.warn({ err: String(err), query }, "Live catalogue search failed; answering from the FaBraH catalogue");
      return { items: local.map((r) => r.item), source: "catalogue" };
    }
    throw err;
  }

  await saveProducts(provider.name, live);
  await db
    .insert(schema.catalogSearches)
    .values({ queryKey: key, provider: provider.name, resultCount: live.length })
    .onConflictDoUpdate({ target: schema.catalogSearches.queryKey, set: { provider: provider.name, resultCount: live.length, searchedAt: new Date() } });

  const seen = new Set(live.map((p) => `${p.platform}:${p.productId}`));
  const extra = local.map((r) => r.item).filter((p) => !seen.has(`${p.platform}:${p.productId}`));
  return { items: [...live, ...extra].slice(0, MAX_RESULTS), source: "live" };
}

/** Upserts search results into the catalogue (latest price, title and photo win). */
export async function saveProducts(provider: string, items: ProductSummary[]) {
  const unique = [...new Map(items.map((p) => [`${p.platform}:${p.productId}`, p])).values()];
  if (!unique.length) return;
  await db
    .insert(schema.catalogProducts)
    .values(
      unique.map((p) => ({
        platform: p.platform,
        productId: p.productId,
        titleEn: p.titleEn,
        image: p.image,
        priceFen: p.priceFen,
        moq: p.moq,
        sellerRating: p.sellerRating,
        sellerName: p.sellerName ?? null,
        trusted: p.trusted ?? false,
        priceTiers: p.priceTiers ?? [],
        provider,
      })),
    )
    .onConflictDoUpdate({
      target: [schema.catalogProducts.platform, schema.catalogProducts.productId],
      set: {
        titleEn: sql`excluded.title_en`,
        image: sql`excluded.image`,
        priceFen: sql`excluded.price_fen`,
        moq: sql`excluded.moq`,
        sellerRating: sql`excluded.seller_rating`,
        sellerName: sql`excluded.seller_name`,
        trusted: sql`excluded.trusted`,
        priceTiers: sql`excluded.price_tiers`,
        provider: sql`excluded.provider`,
        timesSeen: sql`${schema.catalogProducts.timesSeen} + 1`,
        lastSeenAt: new Date(),
      },
    });
}

/**
 * Full-text search of the saved catalogue (English stemming). Products matching every word come
 * first, then products matching some of the words; within each, 1688 first, then trusted sellers,
 * best match and most often seen.
 */
export async function localSearch(query: string, platform?: Platform): Promise<{ item: ProductSummary; allWords: boolean }[]> {
  const q = query.trim().slice(0, 200);
  if (!q) return [];
  const platformFilter = platform ? sql`and platform = ${platform}` : sql``;
  const rows = await db.execute<{
    platform: Platform;
    product_id: string;
    title_en: string;
    image: string;
    price_fen: number;
    moq: number;
    seller_rating: string | null;
    seller_name: string | null;
    trusted: boolean;
    price_tiers: { minQty: number; priceFen: number }[];
    all_words: boolean;
  }>(sql`
    with q as (
      select websearch_to_tsquery('english', ${q}) as qa,
             (select string_agg(quote_literal(l), ' | ') from unnest(tsvector_to_array(to_tsvector('english', ${q}))) as l) as any_words
    )
    select platform, product_id, title_en, image, price_fen, moq, seller_rating, seller_name, trusted, price_tiers, (tsv @@ q.qa) as all_words
    from catalog_products, q
    where not hidden and q.any_words is not null and tsv @@ to_tsquery('simple', q.any_words) ${platformFilter}
    order by all_words desc, (platform = '1688') desc, trusted desc, ts_rank(tsv, to_tsquery('simple', q.any_words)) desc, times_seen desc, last_seen_at desc
    limit ${MAX_RESULTS}
  `);
  return rows.map((r) => ({
    allWords: r.all_words,
    item: {
      platform: r.platform,
      productId: r.product_id,
      titleEn: r.title_en,
      image: r.image,
      priceFen: Number(r.price_fen),
      moq: Number(r.moq),
      sellerRating: r.seller_rating === null ? null : Number(r.seller_rating),
      ...extras(r.seller_name, r.trusted, r.price_tiers),
    },
  }));
}

/** Admin: catalogue size, paid searches, and the newest (or matching) products. */
export async function catalogueOverview(query?: string) {
  const [{ products, hidden }] = await db.execute<{ products: number; hidden: number }>(
    sql`select count(*)::int as products, count(*) filter (where hidden)::int as hidden from catalog_products`,
  );
  const [{ searches, last30 }] = await db.execute<{ searches: number; last30: number }>(
    sql`select count(*)::int as searches, count(*) filter (where searched_at > now() - interval '30 days')::int as last30 from catalog_searches`,
  );
  const rows = query?.trim()
    ? await db.execute<{ platform: Platform; product_id: string; title_en: string; image: string; price_fen: number; times_seen: number; hidden: boolean }>(sql`
        select platform, product_id, title_en, image, price_fen, times_seen, hidden from catalog_products
        where tsv @@ websearch_to_tsquery('english', ${query.trim().slice(0, 200)}) order by times_seen desc limit 100`)
    : await db.execute<{ platform: Platform; product_id: string; title_en: string; image: string; price_fen: number; times_seen: number; hidden: boolean }>(sql`
        select platform, product_id, title_en, image, price_fen, times_seen, hidden from catalog_products order by last_seen_at desc limit 100`);
  return { products, hidden, searches, last30, rows: [...rows] };
}

/** Admin: hide a product from catalogue search results (e.g. prohibited or poor quality), or show it again. */
export async function setCatalogueHidden(platform: Platform, productId: string, hidden: boolean) {
  await db
    .update(schema.catalogProducts)
    .set({ hidden })
    .where(and(eq(schema.catalogProducts.platform, platform), eq(schema.catalogProducts.productId, productId)));
}

/** One saved product (hidden ones too), or null. */
export async function getSavedProduct(platform: Platform, productId: string): Promise<ProductSummary | null> {
  const [r] = await db
    .select()
    .from(schema.catalogProducts)
    .where(and(eq(schema.catalogProducts.platform, platform), eq(schema.catalogProducts.productId, productId)))
    .limit(1);
  return r
    ? {
        platform: r.platform,
        productId: r.productId,
        titleEn: r.titleEn,
        image: r.image,
        priceFen: r.priceFen,
        moq: r.moq,
        sellerRating: r.sellerRating ?? null,
        ...extras(r.sellerName, r.trusted, r.priceTiers as { minQty: number; priceFen: number }[]),
      }
    : null;
}

/** Optional summary fields, left out when empty so plain summaries stay plain. */
function extras(sellerName: string | null, trusted: boolean, priceTiers: { minQty: number; priceFen: number }[] | null): Partial<ProductSummary> {
  return { ...(sellerName ? { sellerName } : {}), ...(trusted ? { trusted } : {}), ...(priceTiers?.length ? { priceTiers } : {}) };
}

/** Most-seen visible catalogue products, 1688 and trusted sellers first (home page "Trending" without paid searches). */
export async function popularProducts(limit: number): Promise<ProductSummary[]> {
  const rows = await db
    .select()
    .from(schema.catalogProducts)
    .where(eq(schema.catalogProducts.hidden, false))
    .orderBy(desc(sql`${schema.catalogProducts.platform} = '1688'`), desc(schema.catalogProducts.timesSeen), desc(schema.catalogProducts.trusted), desc(schema.catalogProducts.lastSeenAt))
    .limit(limit);
  return rows.map((r) => ({
    platform: r.platform,
    productId: r.productId,
    titleEn: r.titleEn,
    image: r.image,
    priceFen: r.priceFen,
    moq: r.moq,
    sellerRating: r.sellerRating ?? null,
    ...extras(r.sellerName, r.trusted, r.priceTiers as { minQty: number; priceFen: number }[]),
  }));
}
