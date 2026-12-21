import { MOCK_PRODUCTS } from "./fixtures/products";
import { parseProductUrl } from "./parse-url";
import { ProductNotFoundError, type Platform, type Product, type ProductProvider, type ProductSummary } from "./types";

export function toSummary(p: Product): ProductSummary {
  return {
    platform: p.platform,
    productId: p.productId,
    titleEn: p.titleEn,
    image: p.images[0]!,
    priceFen: Math.min(...p.variants.map((v) => v.priceFen)),
    moq: p.moq,
    sellerRating: p.sellerRating,
    ...(p.priceTiers.length ? { priceTiers: p.priceTiers } : {}),
  };
}

/**
 * Fixture-backed provider used in dev and tests. Any well-formed link for a product id that
 * isn't in the fixtures returns a deterministic stand-in, so pasting real links works in demos.
 */
export class MockProvider implements ProductProvider {
  readonly name = "mock";
  constructor(private readonly products: Product[] = MOCK_PRODUCTS) {}

  parseUrl(url: string) {
    return parseProductUrl(url);
  }

  async getProduct(platform: Platform, productId: string): Promise<Product> {
    const exact = this.products.find((p) => p.platform === platform && p.productId === productId);
    if (exact) return exact;
    if (productId === "404" || productId.endsWith("0000000404")) throw new ProductNotFoundError(platform, productId);
    // Deterministic stand-in: same id -> same template product.
    const template = this.products[Number(BigInt(productId) % BigInt(this.products.length))]!;
    return { ...template, platform, productId, sourceUrl: template.sourceUrl.replace(template.productId, productId) };
  }

  async searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]> {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return this.products
      .filter((p) => !opts?.platform || p.platform === opts.platform)
      .map((p) => {
        const hay = `${p.titleEn} ${p.title} ${p.category}`.toLowerCase();
        return { p, score: terms.filter((t) => hay.includes(t.replace(/s$/, ""))).length };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => toSummary(x.p));
  }

  async searchByImage(): Promise<ProductSummary[]> {
    // Mock: "visually similar" = a stable slice of the catalogue.
    return this.products.slice(0, 8).map(toSummary);
  }
}
