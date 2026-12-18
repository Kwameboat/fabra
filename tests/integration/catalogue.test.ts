/** FaBraH's own catalogue: paid searches are saved, repeat and similar searches are answered from the database. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProductProvider, ProductSummary } from "@/lib/catalog/types";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const item = (id: string, titleEn: string, priceFen = 1000): ProductSummary => ({
  platform: "1688",
  productId: id,
  titleEn,
  image: `https://img.test/${id}.jpg`,
  priceFen,
  moq: 1,
  sellerRating: null,
});

describe.skipIf(!url)("FaBraH catalogue", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { searchCatalogue, LOCAL_ENOUGH, catalogueOverview, setCatalogueHidden } = await import("@/lib/catalog/library");

  const results: Record<string, ProductSummary[]> = {
    "human hair wig": Array.from({ length: 8 }, (_, i) => item(`9900000${i}`, `Human hair wig ${i}, straight, full lace`)),
    "bluetooth speaker": [item("99100001", "Portable bluetooth speaker, waterproof"), item("99100002", "Mini bluetooth speaker with light")],
  };
  // A plain counter: vitest clears vi.fn() call counts between tests.
  let paid = 0;
  let failNext = false;
  const provider = {
    name: "elim",
    async searchByText(q: string) {
      if (failNext) {
        failNext = false;
        throw new Error("Exceeded request limit");
      }
      paid++;
      return results[q] ?? [];
    },
  } as unknown as ProductProvider;

  async function cleanup() {
    await sql`delete from public.catalog_products where product_id like '99%'`;
    await sql`delete from public.catalog_searches where query_key in ('|human hair wig', '|bluetooth speaker', '|wigs', '|speaker bluetooth', '|kettle')`;
  }
  beforeAll(cleanup);
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  it("pays for the first search and saves every product it returns", async () => {
    const r = await searchCatalogue(provider, "human hair wig");
    expect(r.source).toBe("live");
    expect(r.items).toHaveLength(8);
    expect(paid).toBe(1);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from public.catalog_products where product_id like '990000%'`;
    expect(n).toBe(8);
  });

  it("answers the same and similar searches from the catalogue without paying", async () => {
    expect(LOCAL_ENOUGH).toBeLessThanOrEqual(8);
    const same = await searchCatalogue(provider, "Human  hair WIG");
    const plural = await searchCatalogue(provider, "wigs");
    expect(same.source).toBe("catalogue");
    expect(plural.source).toBe("catalogue");
    expect(plural.items.length).toBe(8);
    expect(paid).toBe(1);
  });

  it("pays once for a rare search, then remembers it even with few matches", async () => {
    await searchCatalogue(provider, "bluetooth speaker");
    expect(paid).toBe(2);
    const again = await searchCatalogue(provider, "bluetooth speaker");
    expect(again.source).toBe("catalogue");
    expect(again.items.map((p) => p.productId).sort()).toEqual(["99100001", "99100002"]);
    expect(paid).toBe(2);
  });

  it("falls back to saved products when the paid search fails", async () => {
    failNext = true;
    const r = await searchCatalogue(provider, "speaker bluetooth");
    expect(r.source).toBe("catalogue");
    expect(r.items).toHaveLength(2);
    failNext = true;
    await expect(searchCatalogue(provider, "kettle")).rejects.toThrow(/request limit/);
  });

  it("hidden products drop out of search results and show in the admin overview", async () => {
    await setCatalogueHidden("1688", "99100001", true);
    const r = await searchCatalogue(provider, "bluetooth speaker");
    expect(r.items.map((p) => p.productId)).toEqual(["99100002"]);
    const o = await catalogueOverview("bluetooth speaker");
    expect(o.rows.find((x) => x.product_id === "99100001")?.hidden).toBe(true);
    expect(o.products).toBeGreaterThanOrEqual(10);
  });
});
