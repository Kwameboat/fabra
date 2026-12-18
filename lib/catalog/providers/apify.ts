import "server-only";
import { z } from "zod";
import { hasChinese, translateTexts } from "@/lib/ai/translate";
import { logger } from "@/lib/logger";
import { getSavedProduct } from "../library";
import { canonicalProductUrl, parseProductUrl } from "../parse-url";
import { ProductNotFoundError, productSchema, productSummarySchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "../types";
import { arr, httpsUrl, int, obj, str, yuanToFen } from "./shared";

export interface ApifyConfig {
  token: string;
  /** Taobao/Tmall actor in API form, e.g. "cliqtomedia~taobao-1688-scraper". */
  actor: string;
  /** 1688 actor (returns MOQ, price breaks and supplier details), e.g. "t3code~1688-product-search-scraper". */
  actor1688: string;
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
 *   trusted sellers (Tmall stores, certified 1688 suppliers with 3+ years) are listed first.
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
    const merged = interleave(lists);
    const ordered = [...merged.filter((s) => s.trusted), ...merged.filter((s) => !s.trusted)];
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

  async getProduct(platform: Platform, productId: string): Promise<Product> {
    const saved = await getSavedProduct(platform, productId);
    if (saved) return productFromSummary(saved);
    if (platform !== "taobao" && platform !== "tmall") throw new ProductNotFoundError(platform, productId);
    const rows = await this.run({ platform: "taobao", productUrls: [canonicalProductUrl(platform, productId)], includeDetails: true, maxItems: 1 });
    const hit = rows.map((r) => mapApifyRow(r, platform)).find((s) => s?.productId === productId);
    if (!hit) throw new ProductNotFoundError(platform, productId);
    const [withTitle] = await withEnglishTitles([hit]);
    return productFromSummary(withTitle!);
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
  const moq = Math.max(1, Math.floor(num(r.minOrderQuantity) ?? num(r.moqText) ?? 1));
  const tiers = arr(r.priceTiers)
    .map(obj)
    .map((t) => ({ minQty: Math.floor(num(t.minQty ?? t.minQuantity ?? t.startQuantity ?? t.beginAmount ?? t.quantity) ?? 0), priceFen: yuanToFen(t.price ?? t.priceFen) ?? -1 }))
    .filter((t) => t.minQty > 0 && t.priceFen >= 0)
    .sort((a, b) => a.minQty - b.minQty);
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

/** Alternates between the marketplaces' result lists so both show near the top. */
function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]!);
  return out;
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
