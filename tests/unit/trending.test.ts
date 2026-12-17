import { describe, expect, it } from "vitest";
import { getTrendingProducts, TRENDING_QUERIES } from "@/lib/catalog/trending";

describe("home trending products", () => {
  it("returns one distinct top hit per popular search from the catalogue", async () => {
    const items = await getTrendingProducts();
    expect(items.length).toBeGreaterThan(5);
    expect(items.length).toBeLessThanOrEqual(TRENDING_QUERIES.length);
    expect(new Set(items.map((p) => `${p.platform}:${p.productId}`)).size).toBe(items.length);
    expect(items.map((p) => p.titleEn)).toContain("Human hair wig, straight, full lace");
  });

  it("respects the limit", async () => {
    expect(await getTrendingProducts(3)).toHaveLength(3);
  });
});
