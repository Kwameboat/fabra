import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/img/route";
import { productImageSrc } from "@/lib/catalog/image-url";

const call = (u: string) => GET(new Request(`https://fabrah.test/api/img?u=${encodeURIComponent(u)}`));

describe("product image proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("routes marketplace photos through /api/img and leaves local ones alone", () => {
    expect(productImageSrc("//img.alicdn.com/a.jpg")).toBe(`/api/img?u=${encodeURIComponent("https://img.alicdn.com/a.jpg")}`);
    expect(productImageSrc("/mock-products/1-1.svg")).toBe("/mock-products/1-1.svg");
    expect(productImageSrc(null)).toBe("");
  });

  it("fetches alicdn photos with a marketplace Referer and caches them", async () => {
    const fetchMock = vi.fn(async (_u: URL, init: RequestInit) => {
      expect(new Headers(init.headers).get("referer")).toBe("https://detail.1688.com/");
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await call("http://cbu01.alicdn.com/img/a.jpg");
    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://cbu01.alicdn.com/img/a.jpg");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toContain("max-age=604800");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("never fetches other hosts (redirects instead), rejects bad URLs, and falls back to the original on errors", async () => {
    const fetchMock = vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    vi.stubGlobal("fetch", fetchMock);
    const other = await call("https://169.254.169.254/latest");
    expect(other.status).toBe(302);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await call("javascript:alert(1)")).status).toBe(400);
    const notImage = await call("https://img.alicdn.com/x.jpg");
    expect(notImage.status).toBe(302);
    expect(notImage.headers.get("location")).toBe("https://img.alicdn.com/x.jpg");
  });
});
