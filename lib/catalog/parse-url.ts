import type { ParsedProductUrl, Platform } from "./types";

/**
 * Pure URL parsing for supported marketplaces. Handles desktop and mobile links,
 * share text with Chinese around the URL, and tells you when a short link must be
 * resolved first (see resolve-short-link.ts).
 */

const URL_IN_TEXT = /https?:\/\/[^\s"'<>，。「」【】（）()]+/i;
// Bare domains people paste without a scheme, e.g. "m.tb.cn/h.5abc" or "detail.1688.com/offer/1.html"
const BARE_URL_IN_TEXT =
  /(?:^|[\s【「(（])((?:[a-z0-9-]+\.)*(?:1688\.com|taobao\.com|tmall\.com|tmall\.hk|tb\.cn|yangkeduo\.com|pinduoduo\.com|aliexpress\.[a-z.]+)\/[^\s"'<>，。「」【】（）()]*)/i;

/** Find the first URL in pasted text (share messages often wrap it in Chinese text). */
export function extractUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const withScheme = URL_IN_TEXT.exec(trimmed);
  if (withScheme) return stripTrailingPunctuation(withScheme[0]);
  const bare = BARE_URL_IN_TEXT.exec(trimmed);
  if (bare?.[1]) return `https://${stripTrailingPunctuation(bare[1])}`;
  return null;
}

function stripTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?…]+$/u, "");
}

function safeUrl(input: string): URL | null {
  try {
    const u = new URL(input);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const digits = (v: string | null | undefined) => (v && /^\d{4,20}$/.test(v) ? v : null);

/** Short-link hosts that redirect to the real product page. */
const SHORT_HOSTS = ["m.tb.cn", "tb.cn", "qr.1688.com", "p.pinduoduo.com", "a.aliexpress.com", "s.click.aliexpress.com", "click.aliexpress.com"];

export function isShortLink(input: string): boolean {
  const url = safeUrl(extractUrl(input) ?? input);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return SHORT_HOSTS.some((h) => host === h);
}

function fromSearchParams(url: URL, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = digits(url.searchParams.get(k));
    if (v) return v;
  }
  return null;
}

function parse1688(url: URL): string | null {
  // detail.1688.com/offer/123.html, m.1688.com/offer/123.html, detail.m.1688.com/page/index.html?offerId=123
  const m = /\/offer\/(\d{4,20})\.html/i.exec(url.pathname);
  return m?.[1] ?? fromSearchParams(url, "offerId", "offerid", "id");
}

function parseTaobaoLike(url: URL): string | null {
  // item.htm?id=, detail.htm?id=, world.taobao.com/item/123.htm, a.m.taobao.com/i123.htm
  const fromQuery = fromSearchParams(url, "id", "itemId", "item_id");
  if (fromQuery) return fromQuery;
  const world = /\/item\/(\d{4,20})\.htm/i.exec(url.pathname);
  if (world?.[1]) return world[1];
  const am = /\/i(\d{4,20})\.htm/i.exec(url.pathname);
  return am?.[1] ?? null;
}

function parsePinduoduo(url: URL): string | null {
  return fromSearchParams(url, "goods_id", "goodsId");
}

function parseAliExpress(url: URL): string | null {
  // /item/1005001234567890.html, /i/123.html, /store/product/x/123_456.html, ?productId=
  const item = /\/(?:item|i)\/(?:[^/]*\/)?(\d{6,20})\.html/i.exec(url.pathname);
  if (item?.[1]) return item[1];
  const store = /\/store\/product\/[^/]+\/\d+_(\d{6,20})\.html/i.exec(url.pathname);
  if (store?.[1]) return store[1];
  return fromSearchParams(url, "productId", "productIds", "objectId");
}

export function detectPlatform(host: string): Platform | null {
  const h = host.toLowerCase();
  if (hostIs(h, "1688.com")) return "1688";
  if (hostIs(h, "tmall.com") || hostIs(h, "tmall.hk")) return "tmall";
  if (hostIs(h, "taobao.com") || hostIs(h, "tb.cn")) return "taobao";
  if (hostIs(h, "yangkeduo.com") || hostIs(h, "pinduoduo.com")) return "pinduoduo";
  if (/(^|\.)aliexpress\.(com|us|ru|[a-z]{2,3}(\.[a-z]{2})?)$/.test(h)) return "aliexpress";
  return null;
}

/**
 * Parse a product link (or share text containing one). Returns null for unsupported
 * sites, non-product pages and short links (resolve those first).
 */
export function parseProductUrl(input: string): ParsedProductUrl | null {
  const raw = extractUrl(input) ?? input.trim();
  const url = safeUrl(raw);
  if (!url) return null;
  const platform = detectPlatform(url.hostname);
  if (!platform) return null;

  let productId: string | null = null;
  switch (platform) {
    case "1688":
      productId = parse1688(url);
      break;
    case "taobao":
    case "tmall":
      productId = parseTaobaoLike(url);
      break;
    case "pinduoduo":
      productId = parsePinduoduo(url);
      break;
    case "aliexpress":
      productId = parseAliExpress(url);
      break;
  }
  return productId ? { platform, productId } : null;
}

/** Canonical desktop URL for a product, used for "view original listing". */
export function canonicalProductUrl(platform: Platform, productId: string): string {
  switch (platform) {
    case "1688":
      return `https://detail.1688.com/offer/${productId}.html`;
    case "taobao":
      return `https://item.taobao.com/item.htm?id=${productId}`;
    case "tmall":
      return `https://detail.tmall.com/item.htm?id=${productId}`;
    case "pinduoduo":
      return `https://mobile.yangkeduo.com/goods.html?goods_id=${productId}`;
    case "aliexpress":
      return `https://www.aliexpress.com/item/${productId}.html`;
  }
}
