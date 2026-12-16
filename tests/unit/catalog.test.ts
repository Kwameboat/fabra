import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { MOCK_PRODUCTS } from "@/lib/catalog/fixtures/products";
import { HttpApiProvider } from "@/lib/catalog/http-provider";
import { MockProvider } from "@/lib/catalog/mock-provider";
import { productSchema, ProductNotFoundError } from "@/lib/catalog/types";
import { findVariant, unitPriceFen, validateLine, variantOptions } from "@/lib/catalog/variants";
import { HttpFxProvider, MockFxProvider } from "@/lib/fx/providers";
import { server } from "../msw/server";

describe("mock catalogue", () => {
  const provider = new MockProvider();

  it("has ~20 valid products across all platforms", () => {
    expect(MOCK_PRODUCTS.length).toBeGreaterThanOrEqual(20);
    for (const p of MOCK_PRODUCTS) expect(() => productSchema.parse(p)).not.toThrow();
    expect(new Set(MOCK_PRODUCTS.map((p) => p.platform)).size).toBe(5);
  });

  it("parses URLs and returns fixture products", async () => {
    const parsed = provider.parseUrl("https://detail.1688.com/offer/624596478123.html");
    expect(parsed).toEqual({ platform: "1688", productId: "624596478123" });
    const p = await provider.getProduct("1688", "624596478123");
    expect(p.titleEn).toMatch(/T-shirt/);
    expect(p.sourceUrl).toBe("https://detail.1688.com/offer/624596478123.html");
  });

  it("returns a deterministic stand-in for unknown ids", async () => {
    const a = await provider.getProduct("taobao", "123456789");
    const b = await provider.getProduct("taobao", "123456789");
    expect(a).toEqual(b);
    expect(a.productId).toBe("123456789");
  });

  it("throws not found for the 404 sentinel", async () => {
    await expect(provider.getProduct("taobao", "404")).rejects.toBeInstanceOf(ProductNotFoundError);
  });

  it("searches by text and platform", async () => {
    const res = await provider.searchByText("running shoes");
    expect(res[0]?.titleEn).toMatch(/running shoes/i);
    expect(await provider.searchByText("shirt", { platform: "taobao" })).toEqual([]);
    expect(await provider.searchByText("zzzz")).toEqual([]);
    expect((await provider.searchByImage()).length).toBe(8);
  });
});

describe("variants and tiers", () => {
  const tshirt = MOCK_PRODUCTS.find((p) => p.productId === "624596478123")!;
  const wig = MOCK_PRODUCTS.find((p) => p.productId === "702233445566")!;

  it("picks the tier price for the quantity", () => {
    const v = tshirt.variants[0]!;
    expect(unitPriceFen(tshirt, v, 2)).toBe(1850);
    expect(unitPriceFen(tshirt, v, 50)).toBe(1650);
    expect(unitPriceFen(tshirt, v, 500)).toBe(1480);
    expect(unitPriceFen(tshirt, v, 1)).toBe(1850); // below first tier -> first tier
  });

  it("keeps a variant premium on top of tiers", () => {
    const pricey = { ...tshirt.variants[0]!, priceFen: 2050 };
    expect(unitPriceFen(tshirt, pricey, 50)).toBe(1850);
  });

  it("uses the variant price when there are no tiers", () => {
    expect(unitPriceFen(wig, wig.variants[2]!, 1)).toBe(40000);
  });

  it("lists options and finds variants", () => {
    expect(variantOptions(tshirt)).toEqual([
      { name: "Colour", values: ["White", "Black", "Navy"] },
      { name: "Size", values: ["M", "L", "XL", "XXL"] },
    ]);
    expect(findVariant(tshirt, { Colour: "Black", Size: "XL" })?.skuId).toBe("T12");
    expect(findVariant(tshirt, { Colour: "Pink", Size: "XL" })).toBeUndefined();
  });
});

describe("HttpApiProvider skeleton", () => {
  const provider = new HttpApiProvider({ baseUrl: "https://catalog.test", apiKey: "k" });

  it("maps 404 to ProductNotFoundError and fails loudly until mapped", async () => {
    server.use(
      http.get("https://catalog.test/item", ({ request }) =>
        new URL(request.url).searchParams.get("id") === "404" ? new HttpResponse(null, { status: 404 }) : HttpResponse.json({ any: 1 }),
      ),
    );
    await expect(provider.getProduct("taobao", "404")).rejects.toBeInstanceOf(ProductNotFoundError);
    await expect(provider.getProduct("taobao", "1")).rejects.toThrow(/not implemented/);
  });

  it("surfaces API errors", async () => {
    server.use(http.get("https://catalog.test/search", () => new HttpResponse(null, { status: 500 })));
    await expect(provider.searchByText("x", { platform: "1688" })).rejects.toThrow(/500/);
  });

  it("image search needs a URL", async () => {
    await expect(provider.searchByImage({ base64: "x" })).rejects.toThrow(/signed image URL/);
    server.use(http.get("https://catalog.test/search-image", () => HttpResponse.json([])));
    await expect(provider.searchByImage({ url: "https://x/y.jpg" })).rejects.toThrow(/not implemented/);
    expect(provider.parseUrl("https://item.taobao.com/item.htm?id=681234567890")?.platform).toBe("taobao");
  });
});

describe("FX providers", () => {
  it("mock returns placeholder rates", async () => {
    expect(await new MockFxProvider().fetchRates()).toEqual({ CNY_GHS: "2.0500", USD_GHS: "14.8000" });
  });

  it("http derives CNY->GHS from USD-based rates", async () => {
    server.use(http.get("https://fx.test/latest", () => HttpResponse.json({ rates: { GHS: 14.8, CNY: 7.2 } })));
    const rates = await new HttpFxProvider({ url: "https://fx.test/latest", apiKey: "k" }).fetchRates();
    expect(rates).toEqual({ USD_GHS: "14.800000", CNY_GHS: "2.055556" });
  });

  it("http rejects bad responses", async () => {
    server.use(http.get("https://fx.test/bad", () => HttpResponse.json({ rates: { GHS: -1 } })));
    await expect(new HttpFxProvider({ url: "https://fx.test/bad" }).fetchRates()).rejects.toThrow();
    server.use(http.get("https://fx.test/down", () => new HttpResponse(null, { status: 503 })));
    await expect(new HttpFxProvider({ url: "https://fx.test/down" }).fetchRates()).rejects.toThrow(/503/);
  });
});

describe("validateLine", () => {
  const tshirt = MOCK_PRODUCTS.find((p) => p.productId === "624596478123")!;
  const brush = MOCK_PRODUCTS.find((p) => p.productId === "634567890123")!;

  it("accepts a valid line", () => {
    expect(validateLine(tshirt, "T00", 2)).toBeNull();
  });
  it.each([
    [tshirt, "T00", 0, "BAD_QUANTITY"],
    [tshirt, "T00", 1.5, "BAD_QUANTITY"],
    [tshirt, "T00", 100_001, "BAD_QUANTITY"],
    [tshirt, "NOPE", 2, "UNKNOWN_VARIANT"],
    [tshirt, "T00", 1, "BELOW_MOQ"],
    [tshirt, "T00", 5001, "OUT_OF_STOCK"],
    [brush, "TB-W", 1, "OUT_OF_STOCK"],
  ])("rejects %#", (product, sku, qty, code) => {
    expect(validateLine(product, sku as string, qty as number)?.code).toBe(code);
  });
  it("explains low stock", () => {
    expect(validateLine(brush, "TB-B", 50)?.message).toMatch(/Only 45 left/);
  });
});
