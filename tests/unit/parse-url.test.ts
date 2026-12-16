import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { canonicalProductUrl, detectPlatform, extractUrl, isShortLink, parseProductUrl } from "@/lib/catalog/parse-url";
import { parseProductInput, resolveShortLink } from "@/lib/catalog/resolve-short-link";
import { PLATFORMS } from "@/lib/catalog/types";
import { server } from "../msw/server";

describe("parseProductUrl", () => {
  it.each([
    // 1688
    ["https://detail.1688.com/offer/624596478123.html", "1688", "624596478123"],
    ["https://detail.1688.com/offer/624596478123.html?spm=a26352.13672862.offerlist.1", "1688", "624596478123"],
    ["http://m.1688.com/offer/624596478123.html?sk=consign", "1688", "624596478123"],
    ["https://detail.m.1688.com/page/index.html?offerId=624596478123&sortType=", "1688", "624596478123"],
    ["detail.1688.com/offer/624596478123.html", "1688", "624596478123"],
    // Taobao
    ["https://item.taobao.com/item.htm?id=681234567890", "taobao", "681234567890"],
    ["https://item.taobao.com/item.htm?spm=a1z10.1&id=681234567890&ns=1", "taobao", "681234567890"],
    ["https://h5.m.taobao.com/awp/core/detail.htm?id=681234567890", "taobao", "681234567890"],
    ["https://m.intl.taobao.com/detail/detail.html?id=681234567890", "taobao", "681234567890"],
    ["https://world.taobao.com/item/681234567890.htm", "taobao", "681234567890"],
    ["https://a.m.taobao.com/i681234567890.htm", "taobao", "681234567890"],
    ["https://main.m.taobao.com/detail/index.html?itemId=681234567890", "taobao", "681234567890"],
    // Tmall
    ["https://detail.tmall.com/item.htm?id=612345678901&skuId=4", "tmall", "612345678901"],
    ["https://detail.m.tmall.com/item.htm?id=612345678901", "tmall", "612345678901"],
    ["https://chaoshi.detail.tmall.com/item.htm?id=612345678901", "tmall", "612345678901"],
    ["https://detail.tmall.hk/hk/item.htm?id=612345678901", "tmall", "612345678901"],
    // Pinduoduo
    ["https://mobile.yangkeduo.com/goods.html?goods_id=398765432101", "pinduoduo", "398765432101"],
    ["https://mobile.yangkeduo.com/goods2.html?goods_id=398765432101&page_from=23", "pinduoduo", "398765432101"],
    ["https://mobile.pinduoduo.com/goods.html?goods_id=398765432101", "pinduoduo", "398765432101"],
    ["https://yangkeduo.com/goods.html?goodsId=398765432101", "pinduoduo", "398765432101"],
    // AliExpress
    ["https://www.aliexpress.com/item/1005004567890123.html", "aliexpress", "1005004567890123"],
    ["https://www.aliexpress.com/item/1005004567890123.html?spm=a2g0o.productlist&pdp_ext_f=x", "aliexpress", "1005004567890123"],
    ["https://m.aliexpress.com/item/1005004567890123.html", "aliexpress", "1005004567890123"],
    ["https://aliexpress.us/item/3256804567890123.html", "aliexpress", "3256804567890123"],
    ["https://fr.aliexpress.com/item/1005004567890123.html", "aliexpress", "1005004567890123"],
    ["https://www.aliexpress.com/i/1005004567890123.html", "aliexpress", "1005004567890123"],
    ["https://www.aliexpress.com/store/product/Some-Thing/1234_32812345678.html", "aliexpress", "32812345678"],
    ["https://m.aliexpress.com/app/web/item.html?productId=1005004567890123", "aliexpress", "1005004567890123"],
  ])("%s", (input, platform, productId) => {
    expect(parseProductUrl(input)).toEqual({ platform, productId });
  });

  it.each([
    ["【淘宝】https://item.taobao.com/item.htm?id=681234567890 「夏季男士T恤」点击链接直接打开", "taobao"],
    ["Check this out: https://detail.1688.com/offer/624596478123.html, nice price!", "1688"],
    ["复制这条信息 detail.1688.com/offer/624596478123.html 打开手机阿里", "1688"],
    ["【天猫】（https://detail.tmall.com/item.htm?id=612345678901）", "tmall"],
  ])("finds the URL inside share text: %s", (text, platform) => {
    expect(parseProductUrl(text)?.platform).toBe(platform);
  });

  it.each([
    "",
    "not a link",
    "https://www.amazon.com/dp/B08N5WRWNW",
    "https://www.taobao.com/",
    "https://shop123.taobao.com/",
    "https://detail.1688.com/",
    "https://m.tb.cn/h.5ABCdEf?tk=xyz",
    "https://item.taobao.com/item.htm?id=abc",
    "https://www.aliexpress.com/category/100003109/women-clothing.html",
    "ftp://detail.1688.com/offer/624596478123.html",
    "javascript:alert(1)",
  ])("returns null for %j", (input) => {
    expect(parseProductUrl(input)).toBeNull();
  });
});

describe("helpers", () => {
  it("extractUrl returns null when there is no URL", () => {
    expect(extractUrl("   ")).toBeNull();
    expect(extractUrl("hello world")).toBeNull();
  });

  it("strips trailing punctuation", () => {
    expect(extractUrl("see https://m.tb.cn/h.5ABC.")).toBe("https://m.tb.cn/h.5ABC");
  });

  it.each([
    ["https://m.tb.cn/h.5ABCdEf?tk=xyz", true],
    ["【淘宝】https://m.tb.cn/h.5ABCdEf?tk=xyz CZ0001 「商品」", true],
    ["https://qr.1688.com/s/abcd1234", true],
    ["https://p.pinduoduo.com/AbCdEf", true],
    ["https://a.aliexpress.com/_mKxYz12", true],
    ["https://s.click.aliexpress.com/e/_DmAbCd", true],
    ["https://item.taobao.com/item.htm?id=681234567890", false],
    ["nonsense", false],
  ])("isShortLink(%s) = %s", (input, expected) => {
    expect(isShortLink(input)).toBe(expected);
  });

  it("detects platforms by host", () => {
    expect(detectPlatform("evil-1688.com")).toBeNull();
    expect(detectPlatform("aliexpress.ru")).toBe("aliexpress");
    expect(detectPlatform("es.aliexpress.com")).toBe("aliexpress");
  });

  it.each(PLATFORMS)("canonical URL round-trips for %s", (platform) => {
    expect(parseProductUrl(canonicalProductUrl(platform, "1234567890123"))).toEqual({ platform, productId: "1234567890123" });
  });
});

describe("resolveShortLink", () => {
  it("follows HTTP redirects to the product page", async () => {
    server.use(
      http.get("https://a.aliexpress.com/_mKxYz12", () =>
        new HttpResponse(null, { status: 302, headers: { Location: "https://www.aliexpress.com/item/1005004567890123.html?x=1" } }),
      ),
    );
    await expect(parseProductInput("https://a.aliexpress.com/_mKxYz12")).resolves.toEqual({
      platform: "aliexpress",
      productId: "1005004567890123",
    });
  });

  it("follows relative redirects across several hops", async () => {
    server.use(
      http.get("https://qr.1688.com/s/abcd1234", () => new HttpResponse(null, { status: 301, headers: { Location: "https://m.1688.com/landing?x=1" } })),
      http.get("https://m.1688.com/landing", () => new HttpResponse(null, { status: 302, headers: { Location: "/offer/624596478123.html" } })),
    );
    await expect(parseProductInput("https://qr.1688.com/s/abcd1234")).resolves.toEqual({ platform: "1688", productId: "624596478123" });
  });

  it("reads the real URL from m.tb.cn HTML pages", async () => {
    server.use(
      http.get("https://m.tb.cn/h.5ABCdEf", () =>
        HttpResponse.html(`<html><script>var url = 'https://a.m.taobao.com/i681234567890.htm?price=1&amp;sourceType=item';</script></html>`),
      ),
    );
    await expect(parseProductInput("【淘宝】https://m.tb.cn/h.5ABCdEf?tk=xyz 「T恤」")).resolves.toEqual({
      platform: "taobao",
      productId: "681234567890",
    });
  });

  it("refuses to follow redirects to non-marketplace hosts (SSRF guard)", async () => {
    server.use(
      http.get("https://p.pinduoduo.com/AbCdEf", () => new HttpResponse(null, { status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data" } })),
    );
    await expect(resolveShortLink("https://p.pinduoduo.com/AbCdEf")).resolves.toBeNull();
  });

  it("returns null on HTML with no product link, errors and network failures", async () => {
    server.use(
      http.get("https://m.tb.cn/h.empty", () => HttpResponse.html("<html>nothing</html>")),
      http.get("https://m.tb.cn/h.gone", () => new HttpResponse(null, { status: 404 })),
      http.get("https://m.tb.cn/h.down", () => HttpResponse.error()),
    );
    await expect(resolveShortLink("https://m.tb.cn/h.empty")).resolves.toBeNull();
    await expect(resolveShortLink("https://m.tb.cn/h.gone")).resolves.toBeNull();
    await expect(resolveShortLink("https://m.tb.cn/h.down")).resolves.toBeNull();
  });

  it("stops after too many hops", async () => {
    server.use(http.get("https://m.tb.cn/h.loop", () => new HttpResponse(null, { status: 302, headers: { Location: "https://m.tb.cn/h.loop" } })));
    await expect(resolveShortLink("https://m.tb.cn/h.loop", { maxHops: 3 })).resolves.toBeNull();
  });

  it("returns direct product links without a network call", async () => {
    await expect(resolveShortLink("https://detail.1688.com/offer/624596478123.html")).resolves.toBe("https://detail.1688.com/offer/624596478123.html");
    await expect(parseProductInput("not a link at all")).resolves.toBeNull();
  });
});
