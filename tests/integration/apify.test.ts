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
  const { ApifyProvider, mapApifyRow, map1688Row, map1688Detail } = await import("@/lib/catalog/providers/apify");
  const { saveProducts } = await import("@/lib/catalog/library");
  const { ProductNotFoundError } = await import("@/lib/catalog/types");

  const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  let reply: unknown[] = [];
  let status = 200;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(status === 200 ? reply : { error: { message: "Monthly usage hard limit exceeded" } }), { status });
  }) as typeof fetch;
  const apify = new ApifyProvider({ token: "tok", actor: "cliqtomedia~taobao-1688-scraper", actor1688: "t3code~1688-product-search-scraper", platform: "taobao", maxItems: 20, fetchImpl, baseUrl: "https://apify.test/v2" });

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
    // Tmall stores count as trusted sellers and come first.
    expect(items).toEqual([
      { platform: "tmall", productId: "882", titleEn: "Wireless earbuds 882", image: "https://img.alicdn.com/882.jpg", priceFen: 1200, moq: 1, sellerRating: null, trusted: true },
      { platform: "taobao", productId: "881", titleEn: "Wireless earbuds 881", image: "https://img.alicdn.com/881.jpg", priceFen: 3590, moq: 1, sellerRating: null },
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

  it("maps 1688 rows with MOQ, price breaks and the trusted flag", () => {
    const r = {
      offerId: "889",
      title: "LED strip 5m",
      minPrice: 4.2,
      priceTiers: [
        { minQuantity: 100, price: "4.20" },
        { minQuantity: 2, price: "5.50" },
      ],
      minOrderQuantity: "2件",
      images: ["https://cbu01.alicdn.com/889.jpg"],
      companyName: "Shenzhen Bright Co.",
      yearsOnPlatform: "5年",
      isCertified: true,
    };
    expect(map1688Row(r)).toEqual({
      platform: "1688",
      productId: "889",
      titleEn: "LED strip 5m",
      image: "https://cbu01.alicdn.com/889.jpg",
      priceFen: 550,
      moq: 2,
      sellerRating: null,
      trusted: true,
      priceTiers: [
        { minQty: 2, priceFen: 550 },
        { minQty: 100, priceFen: 420 },
      ],
      sellerName: "Shenzhen Bright Co.",
    });
    expect(map1688Row({ ...r, yearsOnPlatform: 1 })?.trusted).toBeUndefined();
  });

  it("searches both marketplaces in parallel, 1688 first, trusted sellers first within each, and keeps going if one fails", async () => {
    const both = new ApifyProvider({
      token: "tok",
      actor: "cliqtomedia~taobao-1688-scraper",
      actor1688: "t3code~1688-product-search-scraper",
      platform: "both",
      maxItems: 12,
      baseUrl: "https://apify.test/v2",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (String(input).includes("t3code")) {
          expect(body).toEqual({ query: "led", maxItems: 12 });
          return new Response(JSON.stringify([{ offerId: "8811", title: "A", minPrice: 1, images: ["https://x/a.jpg"] }, { offerId: "8812", title: "B", minPrice: 2, images: ["https://x/b.jpg"], isCertified: true, yearsOnPlatform: 4 }]));
        }
        return new Response(JSON.stringify([row("8813", { shopType: "tmall" }), row("8814")]));
      }) as typeof fetch,
    });
    const items = await both.searchByText("led");
    expect(items.map((i) => i.productId)).toEqual(["8812", "8811", "8813", "8814"]);

    const oneDown = new ApifyProvider({
      token: "tok",
      actor: "cliqtomedia~taobao-1688-scraper",
      actor1688: "t3code~1688-product-search-scraper",
      platform: "both",
      maxItems: 12,
      baseUrl: "https://apify.test/v2",
      fetchImpl: (async (input: RequestInfo | URL) =>
        String(input).includes("t3code") ? new Response("{}", { status: 500 }) : new Response(JSON.stringify([row("8815")]))) as typeof fetch,
    });
    expect((await oneDown.searchByText("led")).map((i) => i.productId)).toEqual(["8815"]);
  });

  it("builds 1688 product pages with MOQ and price breaks from the catalogue", async () => {
    await saveProducts("apify", [map1688Row({ offerId: "8816", title: "Wig", priceTiers: [{ minQuantity: 3, price: 30 }, { minQuantity: 50, price: 25 }], minOrderQuantity: 3, images: ["https://x/w.jpg"] })!]);
    const p = await apify.getProduct("1688", "8816");
    expect(p.moq).toBe(3);
    expect(p.priceTiers).toEqual([
      { minQty: 3, priceFen: 3000 },
      { minQty: 50, priceFen: 2500 },
    ]);
    expect(p.variants[0]!.priceFen).toBe(3000);
  });

  it("maps a 1688 offer page to every photo, named options with prices and stock, and price breaks", () => {
    const p = map1688Detail(
      {
        offer_id: "8820",
        title: "Hair wig",
        images: ["//cbu01.alicdn.com/1.jpg", "https://cbu01.alicdn.com/2.jpg", "//cbu01.alicdn.com/1.jpg"],
        skus: [
          { sku_id: "s1", spec: "Colour:Black;Length:20 inch", price: "60.00", stock: 12 },
          { sku_id: "s2", spec: "Brown>22 inch", price: "65.50", discount_price: "62.00", stock: 0, image: "//cbu01.alicdn.com/s2.jpg" },
        ],
        price_tiers: [
          { price: "55.00", from_quantity: 10 },
          { price: "60.00", from_quantity: 2 },
        ],
        min_order: 2,
      },
      "8820",
      null,
    )!;
    expect(p.images).toEqual(["https://cbu01.alicdn.com/1.jpg", "https://cbu01.alicdn.com/2.jpg"]);
    expect(p.variants).toEqual([
      { skuId: "s1", attributes: { Colour: "Black", Length: "20 inch" }, priceFen: 6000, stock: 12 },
      { skuId: "s2", attributes: { "Option 1": "Brown", "Option 2": "22 inch" }, priceFen: 6200, stock: 0, image: "https://cbu01.alicdn.com/s2.jpg" },
    ]);
    expect(p.priceTiers).toEqual([
      { minQty: 2, priceFen: 6000 },
      { minQty: 10, priceFen: 5500 },
    ]);
    expect(p.moq).toBe(2);
  });

  it("takes the minimum order from the first price break when min_order says 1", () => {
    const p = map1688Detail(
      { offer_id: "8830", title: "Tub", images: ["https://x/t.jpg"], min_order: 1, company: "Ningbo Tubs Co.", price_tiers: [{ price: "120", from_quantity: 2 }, { price: "100", from_quantity: 20 }] },
      "8830",
      null,
    )!;
    expect(p.moq).toBe(2);
    expect(p.sellerName).toBe("Ningbo Tubs Co.");
  });

  it("opens product pages with the detail actors, and falls back to the search row if they fail", async () => {
    const seen: string[] = [];
    let fail = false;
    const detailed = new ApifyProvider({
      token: "tok",
      actor: "cliqtomedia~taobao-1688-scraper",
      actor1688: "t3code~1688-product-search-scraper",
      detail1688Actor: "maksim_lazouski~1688-product-scraper",
      detailTaobaoActor: "laptime~taobao-scraper",
      platform: "both",
      maxItems: 12,
      baseUrl: "https://apify.test/v2",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        seen.push(JSON.stringify(JSON.parse(String(init?.body))));
        if (fail) return new Response("{}", { status: 500 });
        if (u.includes("maksim_lazouski")) return new Response(JSON.stringify([{ offer_id: "8821", title: "Bag", images: ["https://x/1.jpg", "https://x/2.jpg"], skus: [{ sku_id: "a", spec: "Colour:Red", price: 30 }], min_order: 1 }]));
        return new Response(JSON.stringify([{ itemId: "8822", title: "Shoes", price: "99", images: ["//img.alicdn.com/1.jpg", "//img.alicdn.com/2.jpg"], shopName: "Shoe shop" }]));
      }) as typeof fetch,
    });
    const bag = await detailed.getProduct("1688", "8821");
    expect(seen.at(-1)).toBe(JSON.stringify({ offers: ["8821"], maxItems: 1 }));
    expect(bag.images).toHaveLength(2);
    expect(bag.variants[0]!.attributes).toEqual({ Colour: "Red" });

    const shoes = await detailed.getProduct("taobao", "8822");
    expect(JSON.parse(seen.at(-1)!)).toMatchObject({ startUrls: [{ url: "https://item.taobao.com/item.htm?id=8822" }] });
    expect(shoes.images).toEqual(["https://img.alicdn.com/1.jpg", "https://img.alicdn.com/2.jpg"]);
    expect(shoes.variants).toHaveLength(1);
    expect(shoes.sellerName).toBe("Shoe shop");

    fail = true;
    await saveProducts("apify", [map1688Row({ offerId: "8823", title: "Cup", minPrice: 5, images: ["https://x/c.jpg"] })!]);
    const cup = await detailed.getProduct("1688", "8823");
    expect(cup.images).toEqual(["https://x/c.jpg"]);
  });
});
