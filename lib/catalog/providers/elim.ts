import { z } from "zod";
import { logger } from "@/lib/logger";
import { ElimApiError, ElimClient, type ElimConfig } from "@/lib/elim/client";
import { parseProductUrl } from "../parse-url";
import { ProductNotFoundError, productSchema, productSummarySchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "../types";
import { arr, attributesFrom, httpsUrl, int, obj, str, UnsupportedPlatformError, yuanToFen } from "./shared";

/** Elim names 1688 "alibaba"; Tmall items are Taobao items. */
export function elimPlatform(p: Platform): "taobao" | "alibaba" {
  if (p === "taobao" || p === "tmall") return "taobao";
  if (p === "1688") return "alibaba";
  throw new UnsupportedPlatformError("Elim", p);
}
const fromElim = (p: unknown): Platform => (p === "alibaba" || p === "1688" ? "1688" : "taobao");

const sourceUrl = (p: Platform, id: string) => (p === "1688" ? `https://detail.1688.com/offer/${id}.html` : p === "tmall" ? `https://detail.tmall.com/item.htm?id=${id}` : `https://item.taobao.com/item.htm?id=${id}`);

/**
 * Elim Product API v2 (elim.asia/en/docs/product): detail, keyword search and image search for
 * Taobao/Tmall and 1688. Field names follow the docs; anything unexpected fails Zod validation
 * instead of quoting a wrong price.
 */
export class ElimProvider implements ProductProvider {
  readonly name = "elim";
  private readonly api: ElimClient;
  constructor(private readonly cfg: ElimConfig) {
    this.api = new ElimClient(cfg);
  }

  parseUrl(url: string) {
    return parseProductUrl(url);
  }

  async getProduct(platform: Platform, productId: string): Promise<Product> {
    // Platforms Elim doesn't cover look like "not found" to customers (the fallback provider gets a go first).
    if (platform === "pinduoduo" || platform === "aliexpress") throw new ProductNotFoundError(platform, productId);
    let raw: unknown;
    try {
      raw = await this.api.request("POST", "/v2/products/detail", { platform: elimPlatform(platform), id: productId, lang: "en" });
    } catch (err) {
      // 400: Elim rejects plain numeric Taobao ids (it wants the mi_id from its own search results); show "not found" instead of an error page.
      if (err instanceof ElimApiError && (err.status === 404 || err.status === 422 || (err.status === 400 && platform !== "1688"))) throw new ProductNotFoundError(platform, productId);
      throw err;
    }
    const p = obj(raw);
    if (!str(p.id) && !str(p.title)) throw new ProductNotFoundError(platform, productId);
    return productSchema.parse({ ...mapElimProduct(p, platform, productId), raw });
  }

  async searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    const platform = elimPlatform(opts?.platform ?? "1688");
    const raw = obj(await this.api.request("POST", "/v2/products/search", { platform, q: query, lang: "en", page: 1, size: 20, keywordTranslate: true }));
    const items = arr(raw.items);
    const mapped = items.map((i) => mapElimSummary(obj(i), fromElim(platform))).filter((s) => s !== null);
    if (mapped.length < items.length || !items.length) {
      // Field names come from Elim's public docs; log the real shape (keys only, no values) so a mismatch is easy to fix.
      logger.warn({ query, keys: Object.keys(raw), itemKeys: Object.keys(obj(items[0])), items: items.length, mapped: mapped.length }, "Elim search: items dropped or none returned");
    }
    return z.array(productSummarySchema).parse(mapped);
  }

  /** Elim only accepts alicdn image URLs, so our photo is uploaded first to get an image handle. */
  async searchByImage(image: { url?: string; base64?: string }): Promise<ProductSummary[]> {
    const bytes = image.base64 ? Buffer.from(image.base64, "base64") : image.url ? Buffer.from(await (await (this.cfg.fetchImpl ?? fetch)(image.url, { signal: AbortSignal.timeout(15_000) })).arrayBuffer()) : null;
    if (!bytes?.length) throw new Error("Image search needs a photo");
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(bytes)], { type: "image/webp" }), "photo.webp");
    form.set("platform", "alibaba");
    const base = this.cfg.baseUrl.endsWith("/") ? this.cfg.baseUrl : `${this.cfg.baseUrl}/`;
    const up = await (this.cfg.fetchImpl ?? fetch)(new URL("v2/products/upload-image", base), { method: "POST", headers: { "x-api-key": this.cfg.apiKey }, body: form, signal: AbortSignal.timeout(20_000) });
    if (!up.ok) throw new ElimApiError(`Elim image upload failed (${up.status})`, up.status, null);
    const upJson = obj(await up.json());
    const handle = str(obj(upJson.data).imageHandle ?? upJson.imageHandle);
    if (!handle) throw new Error("Elim image upload returned no handle");
    const raw = obj(await this.api.request("POST", "/v2/products/search-by-image", { platform: "alibaba", imageHandle: handle, size: 20, lang: "en" }));
    return z.array(productSummarySchema).parse(arr(raw.items).map((i) => mapElimSummary(obj(i), "1688")).filter((s) => s !== null));
  }
}

export function mapElimProduct(p: Record<string, unknown>, platform: Platform, productId: string): Omit<Product, "raw"> {
  const basePrice = yuanToFen(p.promotion_price) ?? yuanToFen(p.price);
  const images = arr(p.img_urls).map(httpsUrl).filter((u): u is string => !!u);
  const skus = arr(p.skus).map(obj);
  const variants = skus
    .map((s) => {
      const skuId = str(s.sku_id ?? s.skuId ?? s.id ?? s.spec_id ?? s.specId);
      const priceFen = yuanToFen(s.promotion_price) ?? yuanToFen(s.price) ?? basePrice;
      if (!skuId || priceFen === null) return null;
      const attributes = attributesFrom(s.props_names ?? s.properties_name ?? s.properties ?? s.attributes ?? s.props);
      const stock = int(s.quantity ?? s.stock ?? s.amountOnSale);
      return { skuId, attributes: Object.keys(attributes).length ? attributes : { Option: skuId }, priceFen, stock, ...(httpsUrl(s.image ?? s.img_url) ? { image: httpsUrl(s.image ?? s.img_url)! } : {}) };
    })
    .filter((v) => v !== null);
  if (!variants.length && basePrice !== null) variants.push({ skuId: productId, attributes: {}, priceFen: basePrice, stock: int(p.quantity) });
  const tiers = arr(p.price_ranges ?? p.priceRanges)
    .map(obj)
    .map((t) => ({ minQty: int(t.start_quantity ?? t.startQuantity ?? t.min_quantity) ?? 0, priceFen: yuanToFen(t.price) ?? -1 }))
    .filter((t) => t.minQty > 0 && t.priceFen >= 0);
  return {
    sourceUrl: sourceUrl(platform, productId),
    platform,
    productId,
    title: str(p.title) ?? "",
    titleEn: str(p.title_en) ?? str(p.title) ?? "",
    images,
    variants,
    priceTiers: tiers,
    moq: Math.max(1, int(p.moq) ?? 1),
    sellerName: str(p.shop_name) ?? "Seller",
    sellerId: str(p.shop_id) ?? undefined,
    sellerRating: null,
    weightKg: null,
    category: "default",
  };
}

export function mapElimSummary(i: Record<string, unknown>, platform: Platform): ProductSummary | null {
  const productId = str(i.id ?? i.item_id);
  const image = httpsUrl(arr(i.img_urls)[0] ?? i.img_url ?? i.image);
  const priceFen = yuanToFen(i.promotion_price) ?? yuanToFen(i.price);
  if (!productId || !image || priceFen === null) return null;
  return { platform, productId, titleEn: str(i.title_en) ?? str(i.title) ?? "", image, priceFen, moq: Math.max(1, int(i.moq) ?? 1), sellerRating: null };
}
