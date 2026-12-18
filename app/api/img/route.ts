import { isProxiedImageHost } from "@/lib/catalog/image-url";
import { logger } from "@/lib/logger";

const MAX_BYTES = 8 * 1024 * 1024;

/**
 * GET /api/img?u=<marketplace image URL>
 * Fetches a marketplace product photo server-side (with a marketplace Referer, which Alibaba's
 * image servers expect) and serves it from FaBraH's own domain with a long browser cache.
 * Only known marketplace image hosts are fetched; any other https URL is simply redirected to,
 * so this route can't be used to reach other servers.
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("u") ?? "";
  let target: URL;
  try {
    target = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
  } catch {
    return new Response("Bad image URL", { status: 400 });
  }
  if (target.protocol === "http:") target.protocol = "https:";
  if (target.protocol !== "https:") return new Response("Bad image URL", { status: 400 });
  if (!isProxiedImageHost(target.hostname)) return Response.redirect(target.toString(), 302);

  const referer = /1688\.com|cbu\d*\.alicdn\.com/.test(target.hostname) ? "https://detail.1688.com/" : "https://item.taobao.com/";
  try {
    const upstream = await fetch(target, {
      headers: {
        Referer: referer,
        "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
        Accept: "image/avif,image/webp,image/*,*/*;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    const type = upstream.headers.get("content-type") ?? "";
    const length = Number(upstream.headers.get("content-length") ?? 0);
    if (!upstream.ok || !type.startsWith("image/") || length > MAX_BYTES) {
      logger.warn({ host: target.hostname, status: upstream.status, type }, "Product image fetch failed");
      // Let the browser try the original as a last resort.
      return Response.redirect(target.toString(), 302);
    }
    const body = await upstream.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return Response.redirect(target.toString(), 302);
    return new Response(body, {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=604800, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (err) {
    logger.warn({ host: target.hostname, err: String(err) }, "Product image fetch error");
    return Response.redirect(target.toString(), 302);
  }
}
