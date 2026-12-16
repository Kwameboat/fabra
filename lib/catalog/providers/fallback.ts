import { logger } from "@/lib/logger";
import type { Platform, Product, ProductProvider, ProductSummary } from "../types";

/**
 * Tries the primary catalogue first and the secondary when the primary doesn't cover the platform,
 * can't find the product, or is down. Results always say which provider answered (products_cache.provider).
 */
export class FallbackProvider implements ProductProvider {
  readonly name: string;
  constructor(
    private readonly primary: ProductProvider,
    private readonly secondary: ProductProvider,
  ) {
    this.name = `${primary.name}+${secondary.name}`;
  }

  parseUrl(url: string) {
    return this.primary.parseUrl(url);
  }

  private async either<T>(what: string, a: () => Promise<T>, b: () => Promise<T>): Promise<T> {
    try {
      return await a();
    } catch (err) {
      logger.warn({ provider: this.primary.name, what, err: (err as Error).message }, "catalogue fallback");
      return b();
    }
  }

  getProduct(platform: Platform, productId: string): Promise<Product> {
    return this.either("product", () => this.primary.getProduct(platform, productId), () => this.secondary.getProduct(platform, productId));
  }
  searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    return this.either("search", () => this.primary.searchByText(query, opts), () => this.secondary.searchByText(query, opts));
  }
  searchByImage(image: { url?: string; base64?: string }): Promise<ProductSummary[]> {
    return this.either("image", () => this.primary.searchByImage(image), () => this.secondary.searchByImage(image));
  }
}
