/**
 * Marketplace photos (Alibaba's alicdn and friends) often refuse to load on other websites, so
 * they are shown through FaBraH's own /api/img route. Local and data URLs are left alone.
 */
export const PROXIED_IMAGE_HOSTS = ["alicdn.com", "taobaocdn.com", "tbcdn.cn", "1688.com", "taobao.com", "tmall.com", "alibaba.com", "yangkeduo.com", "pddpic.com", "aliexpress-media.com"];

export function isProxiedImageHost(host: string): boolean {
  const h = host.toLowerCase();
  return PROXIED_IMAGE_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
}

export function productImageSrc(url: string | null | undefined): string {
  if (!url) return "";
  if (!/^https?:\/\//i.test(url) && !url.startsWith("//")) return url;
  return `/api/img?u=${encodeURIComponent(url.startsWith("//") ? `https:${url}` : url)}`;
}
