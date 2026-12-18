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
  /** Actor id in API form, e.g. "cliqtomedia~taobao-1688-scraper". */
  actor: string;
  /** Marketplace searched by keyword: taobao (retail, buy one piece) or 1688 (wholesale). */
  platform: "taobao" | "1688";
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
 * Product data from an Apify scraper actor (default: cliqtomedia/taobao-1688-scraper, pay per row).
 * Paid with a card on apify.com, which works from Ghana where Elim top-ups don't.
 *
 * - Search: English words are translated to Chinese (better marketplace results), one actor run
 *   returns up to maxItems products, and their Chinese titles are translated to English.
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

  private async run(input: Record<string, unknown>): Promise<Record<string, unknown>[]> {
    const base = (this.cfg.baseUrl ?? "https://api.apify.com/v2").replace(/\/$/, "");
    const url = `${base}/acts/${encodeURIComponent(this.cfg.actor).replace("%7E", "~")}/run-sync-get-dataset-items?timeout=120&clean=true`;
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(150_000),
    });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = str(obj(obj(body).error).message) ?? res.statusText;
      throw new ApifyError(`Apify ${this.cfg.actor} failed (${res.status}): ${msg}`.slice(0, 400), res.status);
    }
    return arr(body).map(obj);
  }

  async searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    const platform = opts?.platform === "1688" || opts?.platform === "taobao" ? opts.platform : opts?.platform === "tmall" ? "taobao" : this.cfg.platform;
    const [keyword] = hasChinese(query) ? [query] : await translateTexts([query], "en", "zh");
    const rows = await this.run({ platform, keywords: [keyword], maxItems: this.cfg.maxItems });
    const mapped = rows.map((r) => mapApifyRow(r, platform)).filter((s): s is ProductSummary => s !== null);
    if (rows.length && mapped.length < rows.length) logger.warn({ itemKeys: Object.keys(rows[0]!), rows: rows.length, mapped: mapped.length }, "Apify search: rows dropped");
    return z.array(productSummarySchema).parse(await withEnglishTitles(mapped));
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
  return { platform, productId, titleEn: str(r.title) ?? "", image, priceFen, moq: Math.max(1, int(r.minOrder ?? r.minOrderQuantity) ?? 1), sellerRating: null };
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
    priceTiers: [],
    moq: s.moq,
    sellerName: "Seller",
    sellerRating: s.sellerRating,
    weightKg: null,
    category: "default",
  });
}
