import "server-only";
import { z } from "zod";
import { hasChinese, translateTexts } from "@/lib/ai/translate";
import { logger } from "@/lib/logger";
import { getSavedProduct } from "../library";
import { canonicalProductUrl, parseProductUrl } from "../parse-url";
import { ProductNotFoundError, productSchema, productSummarySchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "../types";
import { arr, attributesFrom, httpsUrl, int, obj, str, yuanToFen } from "./shared";

export interface ApifyConfig {
  token: string;
  /** Taobao/Tmall actor in API form, e.g. "cliqtomedia~taobao-1688-scraper". */
  actor: string;
  /** 1688 actor (returns MOQ, price breaks and supplier details), e.g. "t3code~1688-product-search-scraper". */
  actor1688: string;
  /** 1688 product-page actor (all photos, SKUs, price breaks), e.g. "maksim_lazouski~1688-product-scraper". Empty = off. */
  detail1688Actor?: string;
  /** Taobao product-page actor (all photos), e.g. "laptime~taobao-scraper". Empty = off. */
  detailTaobaoActor?: string;
  /** Marketplaces searched by keyword: both, taobao (retail) or 1688 (wholesale). */
  platform: "both" | "taobao" | "1688";
  maxItems: number;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export class ApifyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApifyError";
  }
}

/**
 * Product data from Apify scraper actors (pay per row), paid with a card on apify.com, which works
 * from Ghana where Elim top-ups don't. Taobao/Tmall: cliqtomedia/taobao-1688-scraper. 1688:
 * t3code/1688-product-search-scraper, which returns MOQ, price breaks and supplier details.
 *
 * - Search: English words are translated to Chinese (better marketplace results), each marketplace
 *   is searched with one actor run (in parallel), Chinese titles are translated to English, and
 *   1688 results come first (FaBraH's main source), then Taobao/Tmall, with trusted sellers
 *   (certified 1688 suppliers with 3+ years, Tmall stores) first within each.
 * - Product pages: scrapers don't return options (colours/sizes), so a product is built from what
 *   search saved in the FaBraH catalogue, as one option at the listed price. A Taobao link that
 *   isn't in the catalogue yet is read with one actor run; 1688 pages can't be scraped (captcha).
 */
export class ApifyProvider implements ProductProvider {
  readonly name = "apify";
  constructor(private readonly cfg: ApifyConfig) {}

  parseUrl(url: string) {
    return parseProductUrl(url);
  }

  private async run(input: Record<string, unknown>, actor = this.cfg.actor): Promise<Record<string, unknown>[]> {
    const base = (this.cfg.baseUrl ?? "https://api.apify.com/v2").replace(/\/$/, "");
    const url = `${base}/acts/${encodeURIComponent(actor).replace("%7E", "~")}/run-sync-get-dataset-items?timeout=120&clean=true`;
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(150_000),
    });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = str(obj(obj(body).error).message) ?? res.statusText;
      throw new ApifyError(`Apify ${actor} failed (${res.status}): ${msg}`.slice(0, 400), res.status);
    }
    return arr(body).map(obj);
  }

  async searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    const p = opts?.platform;
    const which: ("taobao" | "1688")[] =
      p === "1688" ? ["1688"] : p === "taobao" || p === "tmall" ? ["taobao"] : this.cfg.platform === "both" ? ["1688", "taobao"] : [this.cfg.platform];
    const [keyword] = hasChinese(query) ? [query] : await translateTexts([query], "en", "zh");
    const settled = await Promise.allSettled(which.map((m) => (m === "1688" ? this.search1688(keyword!) : this.searchTaobao(keyword!))));
    const lists = settled.filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (!lists.length) throw (settled[0] as PromiseRejectedResult).reason;
    for (const r of settled) if (r.status === "rejected") logger.warn({ err: String(r.reason) }, "Apify search failed for one marketplace");
    // 1688 (the main source) first, then Taobao/Tmall; trusted sellers first within each.
    const ordered = lists.flatMap((l) => [...l.filter((s) => s.trusted), ...l.filter((s) => !s.trusted)]);
    return z.array(productSummarySchema).parse(await withEnglishTitles(ordered));
  }

  private async searchTaobao(keyword: string) {
    const rows = await this.run({ platform: "taobao", keywords: [keyword], maxItems: this.cfg.maxItems });
    const mapped = rows.map((r) => mapApifyRow(r, "taobao")).filter((s): s is ProductSummary => s !== null);
    if (rows.length && mapped.length < rows.length) logger.warn({ itemKeys: Object.keys(rows[0]!), rows: rows.length, mapped: mapped.length }, "Apify Taobao search: rows dropped");
    return mapped;
  }

  private async search1688(keyword: string) {
    const rows = await this.run({ query: keyword, maxItems: this.cfg.maxItems }, this.cfg.actor1688);
    const mapped = rows.map(map1688Row).filter((s): s is ProductSummary => s !== null);
    if (rows.length && mapped.length < rows.length) logger.warn({ itemKeys: Object.keys(rows[0]!), rows: rows.length, mapped: mapped.length }, "Apify 1688 search: rows dropped");
    return mapped;
  }

  /**
   * Product page. 1688: one run of the 1688 detail actor gives every photo, the colour/size
   * options (SKUs) with prices and stock, price breaks and MOQ. Taobao/Tmall: one run of the
   * Taobao page actor gives every photo (Taobao hides options from logged-out visitors, so the
   * customer writes their choice). Both cost under a cent and are cached by getProductCached.
   * If the detail run fails, the page is built from the saved search row.
   */
  async getProduct(platform: Platform, productId: string): Promise<Product> {
    const saved = await getSavedProduct(platform, productId);
    try {
      const detailed = platform === "1688" ? await this.detail1688(productId, saved) : platform === "taobao" || platform === "tmall" ? await this.detailTaobao(platform, productId, saved) : null;
      if (detailed) return detailed;
    } catch (err) {
      logger.warn({ platform, productId, err: String(err) }, "Apify product detail failed; using the saved search row");
    }
    if (saved) return productFromSummary(saved);
    if (platform !== "taobao" && platform !== "tmall") throw new ProductNotFoundError(platform, productId);
    const rows = await this.run({ platform: "taobao", productUrls: [canonicalProductUrl(platform, productId)], includeDetails: true, maxItems: 1 });
    const hit = rows.map((r) => mapApifyRow(r, platform)).find((s) => s?.productId === productId);
    if (!hit) throw new ProductNotFoundError(platform, productId);
    const [withTitle] = await withEnglishTitles([hit]);
    return productFromSummary(withTitle!);
  }

  private async detail1688(productId: string, saved: ProductSummary | null): Promise<Product | null> {
    if (!this.cfg.detail1688Actor) return null;
    const rows = await this.run({ offers: [productId], maxItems: 1 }, this.cfg.detail1688Actor);
    const row = rows.find((r) => str(r.offer_id ?? r.offerId ?? r.id) === productId) ?? rows[0];
    if (!row) return null;
    const p = map1688Detail(row, productId, saved);
    return p ? translateProduct(p) : null;
  }

  private async detailTaobao(platform: "taobao" | "tmall", productId: string, saved: ProductSummary | null): Promise<Product | null> {
    if (!this.cfg.detailTaobaoActor) return null;
    const rows = await this.run({ startUrls: [{ url: canonicalProductUrl(platform, productId) }], includeDetails: true, maxItems: 1 }, this.cfg.detailTaobaoActor);
    const row = rows.find((r) => str(r.itemId ?? r.id) === productId) ?? rows[0];
    if (!row) return null;
    const images = imageList(row.images, row.imageUrl ?? row.mainImage);
    const priceFen = yuanToFen(row.price) ?? saved?.priceFen ?? null;
    const title = str(row.titleEn) ?? str(row.title) ?? saved?.titleEn;
    if (!images.length || priceFen === null || !title) return null;
    const base = productFromSummary({
      platform,
      productId,
      titleEn: title,
      image: images[0]!,
      priceFen,
      moq: 1,
      sellerRating: null,
      ...(platform === "tmall" || saved?.trusted ? { trusted: true } : {}),
      ...(str(row.shopName) ? { sellerName: str(row.shopName)! } : saved?.sellerName ? { sellerName: saved.sellerName } : {}),
    });
    return translateProduct({ ...base, images });
  }

  async searchByImage(): Promise<ProductSummary[]> {
    throw new Error("Photo search isn't available with the Apify product source");
  }
}

/** cliqtomedia/taobao-1688-scraper row → summary. Prices are in yuan; rows with an error status are skipped. */
export function mapApifyRow(r: Record<string, unknown>, fallbackPlatform: Platform): ProductSummary | null {
  const status = str(r.status);
  if (status && status !== "complete" && status !== "partial") return null;
  const productId = str(r.itemId ?? r.offerId ?? r.id);
  const image = httpsUrl(arr(r.images)[0] ?? r.image ?? r.mainImage);
  const priceFen = yuanToFen(r.price ?? r.priceMin ?? r.minPrice);
  if (!productId || !/^\d{1,20}$/.test(productId) || !image || priceFen === null) return null;
  const p = str(r.platform);
  const platform: Platform = p === "1688" ? "1688" : p === "taobao" || p === "tmall" ? (str(r.shopType) === "tmall" ? "tmall" : "taobao") : fallbackPlatform;
  const seller = str(r.seller);
  return {
    platform,
    productId,
    titleEn: str(r.title) ?? "",
    image,
    priceFen,
    moq: Math.max(1, int(r.minOrder ?? r.minOrderQuantity) ?? 1),
    sellerRating: null,
    ...(platform === "tmall" ? { trusted: true } : {}),
    ...(seller ? { sellerName: seller } : {}),
  };
}

/** First number in a value like 3, "3", "3年" or "≥2件". */
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const m = typeof v === "string" ? /\d+(\.\d+)?/.exec(v) : null;
  return m ? Number(m[0]) : null;
};

/** t3code/1688-product-search-scraper row → summary with MOQ, price breaks and a trusted flag. */
export function map1688Row(r: Record<string, unknown>): ProductSummary | null {
  const productId = str(r.offerId ?? r.id);
  const images = Array.isArray(r.images) ? r.images : [r.images ?? r.image ?? r.imageUrl];
  const image = httpsUrl(images[0]);
  const listed = yuanToFen(r.minPrice ?? r.price);

  const tiers = arr(r.priceTiers)
    .map(obj)
    .map((t) => ({ minQty: Math.floor(num(t.minQty ?? t.minQuantity ?? t.startQuantity ?? t.beginAmount ?? t.quantity) ?? 0), priceFen: yuanToFen(t.price ?? t.priceFen) ?? -1 }))
    .filter((t) => t.minQty > 0 && t.priceFen >= 0)
    .sort((a, b) => a.minQty - b.minQty);
  // The first price break starts at the minimum order.
  const moq = Math.max(1, Math.floor(num(r.minOrderQuantity) ?? num(r.moqText) ?? 1), tiers[0]?.minQty ?? 1);
  // Price at the minimum order (first price break); bigger quantities get the cheaper breaks in the quote.
  const priceFen = tiers[0]?.priceFen ?? listed;
  if (!productId || !/^\d{1,20}$/.test(productId) || !image || priceFen === null) return null;
  const years = num(r.yearsOnPlatform) ?? 0;
  const certified = r.isCertified === true || r.isCertified === "true";
  const seller = str(r.companyName ?? r.sellerName);
  return {
    platform: "1688",
    productId,
    titleEn: str(r.title) ?? "",
    image,
    priceFen,
    moq,
    sellerRating: null,
    ...(certified && years >= 3 ? { trusted: true } : {}),
    ...(tiers.length ? { priceTiers: tiers } : {}),
    ...(seller ? { sellerName: seller } : {}),
  };
}

async function withEnglishTitles(items: ProductSummary[]): Promise<ProductSummary[]> {
  const idx = items.map((s, i) => (hasChinese(s.titleEn) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return items;
  const english = await translateTexts(
    idx.map((i) => items[i]!.titleEn),
    "zh",
    "en",
  );
  const out = [...items];
  idx.forEach((i, k) => (out[i] = { ...out[i]!, titleEn: english[k]! }));
  return out;
}

/** A product page from a saved summary: one option at the listed price (scrapers don't return options). */
export function productFromSummary(s: ProductSummary): Product {
  return productSchema.parse({
    sourceUrl: canonicalProductUrl(s.platform, s.productId),
    platform: s.platform,
    productId: s.productId,
    title: s.titleEn,
    titleEn: s.titleEn,
    images: [s.image],
    variants: [{ skuId: s.productId, attributes: {}, priceFen: s.priceFen, stock: null }],
    priceTiers: s.priceTiers ?? [],
    moq: s.moq,
    sellerName: s.sellerName ?? "Seller",
    sellerRating: s.sellerRating,
    weightKg: null,
    category: "default",
  });
}

/** All https photo URLs from a list (strings or { url } objects), first one first, no duplicates. */
function imageList(list: unknown, first?: unknown): string[] {
  const urls = [first, ...arr(list)]
    .map((v) => httpsUrl(typeof v === "object" && v ? (obj(v).url ?? obj(v).src) : v))
    .filter((u): u is string => !!u);
  return [...new Set(urls)].slice(0, 20);
}

/** maksim_lazouski/1688-product-scraper offer row → full product with options and price breaks. */
export function map1688Detail(r: Record<string, unknown>, productId: string, saved: ProductSummary | null): Product | null {
  const images = imageList(r.images, r.main_image ?? r.image);
  const tiers = arr(r.price_tiers ?? r.priceTiers)
    .map(obj)
    .map((t) => ({ minQty: int(t.from_quantity ?? t.minQuantity ?? t.min_quantity) ?? 0, priceFen: yuanToFen(t.price) ?? -1 }))
    .filter((t) => t.minQty > 0 && t.priceFen >= 0)
    .sort((a, b) => a.minQty - b.minQty);
  const skuPrices = arr(r.skus)
    .map(obj)
    .map((k) => yuanToFen(k.discount_price) ?? yuanToFen(k.price))
    .filter((n): n is number => n !== null);
  const basePrice = tiers[0]?.priceFen ?? yuanToFen(r.price_min ?? r.price) ?? (skuPrices.length ? Math.min(...skuPrices) : null) ?? saved?.priceFen ?? null;
  if (!images.length || basePrice === null) return null;
  const variants = arr(r.skus)
    .map(obj)
    .map((k) => {
      const skuId = str(k.sku_id ?? k.skuId ?? k.spec_id);
      const priceFen = yuanToFen(k.discount_price) ?? yuanToFen(k.price) ?? basePrice;
      if (!skuId) return null;
      const spec = k.spec ?? k.specs ?? k.attributes;
      let attributes = attributesFrom(spec);
      if (!Object.keys(attributes).length && typeof spec === "string" && spec.trim()) {
        // "红色>XL" or "红色;XL" style specs without names.
        const parts = spec.split(/[>;&,/|]+/).map((x) => x.trim()).filter(Boolean);
        attributes = Object.fromEntries(parts.map((v, i) => [parts.length === 1 ? "Option" : `Option ${i + 1}`, v]));
      }
      const image = httpsUrl(k.image ?? k.img);
      return { skuId, attributes: Object.keys(attributes).length ? attributes : { Option: skuId }, priceFen, stock: int(k.stock), ...(image ? { image } : {}) };
    })
    .filter((v) => v !== null);
  // Some offers report 0 stock on every option while selling normally: treat that as unknown.
  if (variants.length && variants.every((v) => v.stock === 0) && (int(r.stock_total) ?? 0) !== 0) for (const v of variants) v.stock = null;
  // 1688's first price break starts at the minimum order, and some offers report min_order as 1
  // even when the first break starts higher, so the largest of the three wins.
  const moq = Math.max(1, int(r.min_order ?? r.minOrderQuantity) ?? 1, tiers[0]?.minQty ?? 1, saved?.moq ?? 1);
  return productSchema.parse({
    sourceUrl: canonicalProductUrl("1688", productId),
    platform: "1688",
    productId,
    title: str(r.title) ?? saved?.titleEn ?? "",
    titleEn: str(r.title_en) ?? str(r.titleEn) ?? saved?.titleEn ?? str(r.title) ?? "",
    images,
    variants: variants.length ? variants : [{ skuId: productId, attributes: {}, priceFen: basePrice, stock: int(r.stock_total) }],
    priceTiers: tiers.length ? tiers : (saved?.priceTiers ?? []),
    moq,
    sellerName: str(obj(r.supplier).name) ?? str(r.company) ?? str(r.company_name) ?? saved?.sellerName ?? "Seller",
    sellerRating: null,
    weightKg: null,
    category: "default",
  });
}

/** Translates a product's Chinese title and option names/values to English (cached). */
async function translateProduct(p: Product): Promise<Product> {
  const texts = new Set<string>();
  if (hasChinese(p.titleEn)) texts.add(p.titleEn);
  for (const v of p.variants) for (const [k, val] of Object.entries(v.attributes)) for (const t of [k, val]) if (hasChinese(t)) texts.add(t);
  if (!texts.size) return p;
  const list = [...texts];
  const translated = await translateTexts(list, "zh", "en");
  const en = new Map(list.map((t, i) => [t, translated[i] ?? t]));
  const tr = (t: string) => en.get(t) || t;
  return {
    ...p,
    titleEn: tr(p.titleEn),
    variants: p.variants.map((v) => ({
      ...v,
      attributesOriginal: v.attributes,
      attributes: Object.fromEntries(Object.entries(v.attributes).map(([k, val]) => [tr(k), tr(val)])),
    })),
  };
}
