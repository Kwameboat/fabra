/** Apify product source: search rows → summaries, catalogue-backed product pages, Taobao link reads. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

// Rows as cliqtomedia/taobao-1688-scraper documents them.
const row = (itemId: string, extra: Record<string, unknown> = {}) => ({
  platform: "taobao",
  status: "complete",
  itemId,
  title: `Wireless earbuds ${itemId}`,
  price: "35.90",
  currency: "CNY",
  minOrder: null,
  images: [`//img.alicdn.com/${itemId}.jpg`],
  shopType: "taobao",
  ...extra,
});

describe.skipIf(!url)("ApifyProvider", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { ApifyProvider, mapApifyRow } = await import("@/lib/catalog/providers/apify");
  const { saveProducts } = await import("@/lib/catalog/library");
  const { ProductNotFoundError } = await import("@/lib/catalog/types");

  const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  let reply: unknown[] = [];
  let status = 200;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(status === 200 ? reply : { error: { message: "Monthly usage hard limit exceeded" } }), { status });
  }) as typeof fetch;
  const apify = new ApifyProvider({ token: "tok", actor: "cliqtomedia~taobao-1688-scraper", platform: "taobao", maxItems: 20, fetchImpl, baseUrl: "https://apify.test/v2" });

  const cleanup = () => sql`delete from public.catalog_products where product_id like '88%'`;
  beforeAll(cleanup);
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  it("searches with one synchronous actor run and maps rows, skipping errors and rows without a price", async () => {
    reply = [row("881"), row("882", { shopType: "tmall", price: 12 }), row("883", { status: "error" }), row("884", { price: null })];
    const items = await apify.searchByText("wireless earbuds");
    expect(calls[0]!.url).toBe("https://apify.test/v2/acts/cliqtomedia~taobao-1688-scraper/run-sync-get-dataset-items?timeout=120&clean=true");
    expect(calls[0]!.auth).toBe("Bearer tok");
    expect(calls[0]!.body).toEqual({ platform: "taobao", keywords: ["wireless earbuds"], maxItems: 20 });
    expect(items).toEqual([
      { platform: "taobao", productId: "881", titleEn: "Wireless earbuds 881", image: "https://img.alicdn.com/881.jpg", priceFen: 3590, moq: 1, sellerRating: null },
      { platform: "tmall", productId: "882", titleEn: "Wireless earbuds 882", image: "https://img.alicdn.com/882.jpg", priceFen: 1200, moq: 1, sellerRating: null },
    ]);
  });

  it("builds a product page from the catalogue without a paid run", async () => {
    await saveProducts("apify", [mapApifyRow(row("885"), "taobao")!]);
    const before = calls.length;
    const p = await apify.getProduct("taobao", "885");
    expect(calls.length).toBe(before);
    expect(p.variants).toEqual([{ skuId: "885", attributes: {}, priceFen: 3590, stock: null }]);
    expect(p.sourceUrl).toBe("https://item.taobao.com/item.htm?id=885");
  });

  it("reads an unseen Taobao link with one run, and says not found for unseen 1688 links", async () => {
    reply = [row("886")];
    const p = await apify.getProduct("taobao", "886");
    expect(calls.at(-1)!.body).toMatchObject({ platform: "taobao", productUrls: ["https://item.taobao.com/item.htm?id=886"] });
    expect(p.titleEn).toBe("Wireless earbuds 886");
    await expect(apify.getProduct("1688", "887")).rejects.toBeInstanceOf(ProductNotFoundError);
  });

  it("reports Apify errors with their message", async () => {
    status = 402;
    await expect(apify.searchByText("kettle")).rejects.toThrow(/402.*hard limit/);
    status = 200;
  });
});
