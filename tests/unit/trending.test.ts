import { describe, expect, it, vi } from "vitest";
import { clearSearchCache, getCatalog } from "@/lib/catalog/service";
import { getTrendingProducts, resetTrendingCache, TRENDING_QUERIES } from "@/lib/catalog/trending";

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

  it("caches a failed refresh, so errors don't cost a round of searches on every page view", async () => {
    resetTrendingCache();
    clearSearchCache();
    const spy = vi.spyOn(getCatalog(), "searchByText").mockRejectedValue(new Error("Exceeded request limit"));
    const [a, b] = await Promise.all([getTrendingProducts(), getTrendingProducts()]);
    await getTrendingProducts();
    expect(a).toEqual([]);
    expect(b).toEqual([]);
    expect(spy).toHaveBeenCalledTimes(TRENDING_QUERIES.length);
    spy.mockRestore();
    resetTrendingCache();
  });
});
