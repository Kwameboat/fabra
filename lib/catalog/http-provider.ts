import { z } from "zod";
import { parseProductUrl } from "./parse-url";
import {
  ProductNotFoundError,
  productSchema,
  productSummarySchema,
  type Platform,
  type Product,
  type ProductProvider,
  type ProductSummary,
} from "./types";

/**
 * Skeleton adapter for a third-party catalogue API (e.g. OTCommerce, Apify actors, or a
 * 1688/Taobao data reseller). Configure with CATALOG_PROVIDER=http, CATALOG_BASE_URL, CATALOG_API_KEY.
 *
 * TODO(M9): map the chosen provider's response fields in `mapProduct` / `mapSummary`.
 * Every response is validated with Zod; anything unexpected fails loudly instead of quoting wrong prices.
 */
export class HttpApiProvider implements ProductProvider {
  readonly name = "http";

  constructor(
    private readonly cfg: { baseUrl: string; apiKey: string; fetchImpl?: typeof fetch; timeoutMs?: number },
  ) {}

  parseUrl(url: string) {
    return parseProductUrl(url);
  }

  private async get(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(path, this.cfg.baseUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 15_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Catalogue API error ${res.status} for ${url.pathname}`);
    return res.json();
  }

  async getProduct(platform: Platform, productId: string): Promise<Product> {
    // TODO(M9): replace path/params with the provider's item endpoint.
    const raw = await this.get("/item", { platform, id: productId });
    if (raw === null) throw new ProductNotFoundError(platform, productId);
    return productSchema.parse({ ...this.mapProduct(raw, platform, productId), raw });
  }

  async searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    // TODO(M9): provider's keyword search endpoint (Chinese keywords work best; translate first).
    const raw = await this.get("/search", { q: query, ...(opts?.platform ? { platform: opts.platform } : {}) });
    return z.array(productSummarySchema).parse(this.mapSummaries(raw));
  }

  async searchByImage(image: { url?: string; base64?: string }): Promise<ProductSummary[]> {
    // TODO(M9): provider's image search (1688/Taobao "拍立淘"). Usually needs a public image URL.
    if (!image.url) throw new Error("HttpApiProvider.searchByImage needs a signed image URL");
    const raw = await this.get("/search-image", { imageUrl: image.url });
    return z.array(productSummarySchema).parse(this.mapSummaries(raw));
  }

  /** TODO(M9): map provider fields -> Product. Prices must be converted to CNY fen (integers). */
  protected mapProduct(raw: unknown, platform: Platform, productId: string): Omit<Product, "raw"> {
    void raw;
    throw new Error(`HttpApiProvider.mapProduct not implemented (${platform}:${productId})`);
  }

  /** TODO(M9): map provider search results -> ProductSummary[]. */
  protected mapSummaries(raw: unknown): ProductSummary[] {
    void raw;
    throw new Error("HttpApiProvider.mapSummaries not implemented");
  }
}
