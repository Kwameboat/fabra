import { detectPlatform, extractUrl, isShortLink, parseProductUrl } from "./parse-url";
import type { ParsedProductUrl } from "./types";

/**
 * Resolves marketplace short links (m.tb.cn, qr.1688.com, a.aliexpress.com, ...) by following
 * redirects manually. Some (m.tb.cn) answer 200 with an HTML page whose script holds the real
 * URL, so we also scan the body for a parsable product link.
 */
export async function resolveShortLink(
  input: string,
  opts: { fetchImpl?: typeof fetch; maxHops?: number; timeoutMs?: number } = {},
): Promise<string | null> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let current = extractUrl(input) ?? input.trim();
  for (let hop = 0; hop < (opts.maxHops ?? 5); hop++) {
    if (parseProductUrl(current)) return current;
    if (!isAllowedHop(current)) return null;
    let res: Response;
    try {
      res = await fetchImpl(current, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Mobile Safari/537.36" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
      });
    } catch {
      return null;
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    if (res.ok) {
      const body = await res.text();
      const candidates = body.match(/https?:\/\/[^\s"'<>\\]+/gi) ?? [];
      const hit = candidates.map((c) => c.replace(/&amp;/g, "&")).find((c) => parseProductUrl(c));
      return hit ?? null;
    }
    return null;
  }
  return parseProductUrl(current) ? current : null;
}

/** Only ever request marketplace hosts over HTTPS/HTTP (prevents SSRF via crafted redirects). */
function isAllowedHop(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || u.protocol === "http:") && (isShortLink(url) || detectPlatform(u.hostname) !== null);
  } catch {
    return false;
  }
}

/** Parse any pasted input; resolves short links over the network when needed. */
export async function parseProductInput(
  input: string,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<ParsedProductUrl | null> {
  const direct = parseProductUrl(input);
  if (direct) return direct;
  if (!isShortLink(input)) return null;
  const resolved = await resolveShortLink(input, opts);
  return resolved ? parseProductUrl(resolved) : null;
}
