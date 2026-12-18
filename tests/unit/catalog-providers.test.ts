import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { ElimProvider } from "@/lib/catalog/providers/elim";
import { FallbackProvider } from "@/lib/catalog/providers/fallback";
import { OtapiProvider, otapiItemId } from "@/lib/catalog/providers/otapi";
import { attributesFrom, httpsUrl, UnsupportedPlatformError, yuanToFen } from "@/lib/catalog/providers/shared";
import { ProductNotFoundError } from "@/lib/catalog/types";
import { MockProvider } from "@/lib/catalog/mock-provider";
import { server } from "../msw/server";

const ELIM = "https://elim.test/api";
const OT = "https://otapi.test/service-json/";

describe("provider helpers", () => {
  it("converts yuan to fen exactly", () => {
    expect(yuanToFen("12.5")).toBe(1250);
    expect(yuanToFen(0.1 + 0.2)).toBe(30);
    expect(yuanToFen("8.80-12.00")).toBe(880);
    expect(yuanToFen("12.345")).toBe(1234);
    expect(yuanToFen("")).toBeNull();
    expect(yuanToFen("abc")).toBeNull();
  });
  it("normalises image URLs and attributes", () => {
    expect(httpsUrl("//img.alicdn.com/a.jpg")).toBe("https://img.alicdn.com/a.jpg");
    expect(httpsUrl("http://x/a.jpg")).toBe("https://x/a.jpg");
    expect(httpsUrl("ftp://x")).toBeNull();
    expect(attributesFrom("1627207:28341:Colour:Black;20509:28315:Size:XL")).toEqual({ Colour: "Black", Size: "XL" });
    expect(attributesFrom([{ name: "Colour", value: "Red" }])).toEqual({ Colour: "Red" });
  });
});

describe("ElimProvider", () => {
  const elim = new ElimProvider({ baseUrl: ELIM, apiKey: "k" });

  it("maps a 1688 product with SKUs, tiers and MOQ, sending the API key", async () => {
    let seen: unknown = null;
    server.use(
      http.post(`${ELIM}/v2/products/detail`, async ({ request }) => {
        if (request.headers.get("x-api-key") !== "k") return new HttpResponse(null, { status: 401 });
        seen = await request.json();
        return HttpResponse.json({
          data: {
            id: "624596478123",
            title: "女士手提包",
            title_en: "Women's handbag",
            price: "35.00",
            moq: 2,
            shop_id: "s1",
            shop_name: "Guangzhou Bags Co",
            img_urls: ["//cbu01.alicdn.com/a.jpg"],
            price_ranges: [{ start_quantity: 2, price: "35.00" }, { start_quantity: 50, price: "30.50" }],
            skus: [
              { sku_id: "111", price: "35.00", quantity: 120, props_names: "0:0:Colour:Black" },
              { sku_id: "222", promotion_price: "33.00", price: "36.00", quantity: 0, props_names: "0:1:Colour:Brown" },
            ],
          },
        });
      }),
    );
    const p = await elim.getProduct("1688", "624596478123");
    expect(seen).toEqual({ platform: "alibaba", id: "624596478123", lang: "en" });
    expect(p).toMatchObject({ platform: "1688", titleEn: "Women's handbag", moq: 2, sellerName: "Guangzhou Bags Co", images: ["https://cbu01.alicdn.com/a.jpg"], sourceUrl: "https://detail.1688.com/offer/624596478123.html" });
    expect(p.variants).toEqual([
      { skuId: "111", attributes: { Colour: "Black" }, priceFen: 3500, stock: 120 },
      { skuId: "222", attributes: { Colour: "Brown" }, priceFen: 3300, stock: 0 },
    ]);
    expect(p.priceTiers).toEqual([{ minQty: 2, priceFen: 3500 }, { minQty: 50, priceFen: 3050 }]);
  });

  it("maps not-found and refuses platforms it doesn't cover", async () => {
    server.use(http.post(`${ELIM}/v2/products/detail`, () => HttpResponse.json({ message: "not found" }, { status: 404 })));
    await expect(elim.getProduct("taobao", "1")).rejects.toBeInstanceOf(ProductNotFoundError);
    await expect(elim.getProduct("pinduoduo", "1")).rejects.toBeInstanceOf(ProductNotFoundError);
    await expect(elim.searchByText("x", { platform: "aliexpress" })).rejects.toBeInstanceOf(UnsupportedPlatformError);
  });

  it("treats Elim's 400 for a plain numeric Taobao id as not found, but not for 1688", async () => {
    server.use(http.post(`${ELIM}/v2/products/detail`, () => HttpResponse.json({ message: "mi_id required" }, { status: 400 })));
    await expect(elim.getProduct("taobao", "6543210987")).rejects.toBeInstanceOf(ProductNotFoundError);
    await expect(elim.getProduct("1688", "6543210987")).rejects.not.toBeInstanceOf(ProductNotFoundError);
  });

  it("searches by keyword and by an uploaded photo", async () => {
    server.use(
      http.post(`${ELIM}/v2/products/search`, () => HttpResponse.json({ paginate: { total: 2 }, items: [{ id: "1", title_en: "Bag", price: "10", img_urls: ["https://i/1.jpg"] }, { id: "2", title: "no image" }] })),
      http.post(`${ELIM}/v2/products/upload-image`, () => HttpResponse.json({ data: { imageId: "x", imageHandle: "h1" } })),
      http.post(`${ELIM}/v2/products/search-by-image`, async ({ request }) => {
        const b = (await request.json()) as { imageHandle: string };
        return HttpResponse.json({ items: b.imageHandle === "h1" ? [{ id: "9", title_en: "Same bag", price: "9.90", img_urls: ["https://i/9.jpg"], moq: 3 }] : [] });
      }),
    );
    expect(await elim.searchByText("handbag")).toEqual([{ platform: "1688", productId: "1", titleEn: "Bag", image: "https://i/1.jpg", priceFen: 1000, moq: 1, sellerRating: null }]);
    const byImage = await elim.searchByImage({ base64: Buffer.from("img").toString("base64") });
    expect(byImage.map((r) => [r.productId, r.priceFen, r.moq])).toEqual([["9", 990, 3]]);
  });
});

describe("OtapiProvider", () => {
  const ot = new OtapiProvider({ baseUrl: OT, instanceKey: "ik" });

  it("uses OTAPI item ids", () => {
    expect(otapiItemId("1688", "123")).toBe("abb-123");
    expect(otapiItemId("tmall", "123")).toBe("123");
    expect(() => otapiItemId("aliexpress", "1")).toThrow(UnsupportedPlatformError);
  });

  it("maps GetItemFullInfo configured items to variants", async () => {
    server.use(
      http.post(`${OT}GetItemFullInfo`, async ({ request }) => {
        const form = new URLSearchParams(await request.text());
        if (form.get("instanceKey") !== "ik" || form.get("itemId") !== "681234567890") return HttpResponse.json({ ErrorCode: "NotFound" });
        return HttpResponse.json({
          ErrorCode: "Ok",
          OtapiItemFullInfo: {
            Id: "681234567890",
            Title: "Cotton T-shirt",
            OriginalTitle: "纯棉T恤",
            MainPictureUrl: "https://img.alicdn.com/main.jpg",
            Pictures: [{ Url: "https://img.alicdn.com/s.jpg", Large: { Url: "https://img.alicdn.com/l.jpg" } }],
            Price: { OriginalPrice: 29.9 },
            FirstLotQuantity: 1,
            VendorName: "Tee Shop",
            VendorId: "v1",
            VendorScore: 16,
            PhysicalParameters: { Weight: 0.25 },
            Attributes: [
              { Pid: "1627207", Vid: "1", PropertyName: "Colour", Value: "White", OriginalPropertyName: "颜色", OriginalValue: "白色", IsConfigurator: true, ImageUrl: "//img.alicdn.com/w.jpg" },
              { Pid: "20509", Vid: "2", PropertyName: "Size", Value: "L", IsConfigurator: true },
            ],
            ConfiguredItems: [{ Id: "5001", Quantity: 40, Price: { OriginalPrice: 31.5 }, Configurators: [{ Pid: "1627207", Vid: "1" }, { Pid: "20509", Vid: "2" }] }],
          },
        });
      }),
    );
    const p = await ot.getProduct("taobao", "681234567890");
    expect(p).toMatchObject({ title: "纯棉T恤", titleEn: "Cotton T-shirt", images: ["https://img.alicdn.com/l.jpg"], sellerName: "Tee Shop", sellerRating: 4, weightKg: 0.25 });
    expect(p.variants).toEqual([{ skuId: "5001", attributes: { Colour: "White", Size: "L" }, attributesOriginal: { 颜色: "白色" }, priceFen: 3150, stock: 40, image: "https://img.alicdn.com/w.jpg" }]);
    await expect(ot.getProduct("taobao", "1")).rejects.toBeInstanceOf(ProductNotFoundError);
  });

  it("searches with escaped XML parameters and reports API errors", async () => {
    let xml = "";
    server.use(
      http.post(`${OT}BatchSearchItemsFrame`, async ({ request }) => {
        xml = new URLSearchParams(await request.text()).get("xmlSearchParameters") ?? "";
        return HttpResponse.json({ ErrorCode: "Ok", Result: { Items: { Items: { Content: [{ Id: "abb-77", Title: "Rice cooker", MainPictureUrl: "https://i/r.jpg", Price: { OriginalPrice: "88" }, FirstLotQuantity: 2 }] } } } });
      }),
    );
    const res = await ot.searchByText("rice <cooker> & pot");
    expect(xml).toBe("<SearchItemsParameters><ItemTitle>rice &lt;cooker&gt; &amp; pot</ItemTitle><Provider>Alibaba1688</Provider></SearchItemsParameters>");
    expect(res).toEqual([{ platform: "1688", productId: "77", titleEn: "Rice cooker", image: "https://i/r.jpg", priceFen: 8800, moq: 2, sellerRating: null }]);
    server.use(http.post(`${OT}BatchSearchItemsFrame`, () => HttpResponse.json({ ErrorCode: "AccessDenied" })));
    await expect(ot.searchByText("x")).rejects.toThrow(/AccessDenied/);
    expect(() => ot.searchByImage({ base64: "x" })).toThrow(/image URL/);
  });
});

describe("FallbackProvider", () => {
  it("uses the second provider when the first can't help", async () => {
    server.use(http.post(`${ELIM}/v2/products/detail`, () => new HttpResponse(null, { status: 503 })));
    const f = new FallbackProvider(new ElimProvider({ baseUrl: ELIM, apiKey: "k" }), new MockProvider());
    expect(f.name).toBe("elim+mock");
    const p = await f.getProduct("taobao", "681234567890");
    expect(p.productId).toBe("681234567890");
    expect((await f.searchByText("bag", { platform: "pinduoduo" })).length).toBeGreaterThanOrEqual(0);
  });
});
