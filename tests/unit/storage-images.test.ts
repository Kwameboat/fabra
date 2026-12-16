import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { http, HttpResponse } from "msw";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { ImageError, sanitizeImage } from "@/lib/images/sanitize";
import { ApiPartner, ManualPartner } from "@/lib/partners";
import { MockStorage } from "@/lib/storage";
import { server } from "../msw/server";

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

describe("sanitizeImage", () => {
  it("re-encodes to WebP, strips EXIF and caps the size", async () => {
    const jpeg = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#f5c518" } })
      .jpeg()
      .withExif({ IFD0: { Artist: "secret person", Copyright: "x" } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    const out = await sanitizeImage(jpeg);
    expect(out.contentType).toBe("image/webp");
    expect(out.width).toBe(2000);
    const meta = await sharp(out.bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("rejects non-images, empty and oversized files", async () => {
    await expect(sanitizeImage(Buffer.from("not an image"))).rejects.toBeInstanceOf(ImageError);
    await expect(sanitizeImage(Buffer.alloc(0))).rejects.toThrow(/empty/);
    await expect(sanitizeImage(Buffer.alloc(9 * 1024 * 1024))).rejects.toThrow(/8 MB/);
    const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#000" } }).gif().toBuffer();
    await expect(sanitizeImage(gif)).rejects.toThrow(/JPEG, PNG/);
  });
});

describe("MockStorage", () => {
  it("stores files and serves them only through valid, unexpired signatures", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "fabra-storage-"));
    dirs.push(dir);
    const s = new MockStorage(dir, "secret");
    await s.upload("qc-photos", "orders/a/b.webp", Buffer.from("hi"), "image/webp");
    expect((await s.read("qc-photos", "orders/a/b.webp")).toString()).toBe("hi");
    await expect(s.upload("qc-photos", "orders/a/b.webp", Buffer.from("again"), "image/webp")).rejects.toThrow(); // never overwrite

    const url = new URL(await s.signedUrl("qc-photos", "orders/a/b.webp", 60), "http://x");
    expect(url.pathname).toBe("/api/dev/files/qc-photos/orders/a/b.webp");
    const exp = Number(url.searchParams.get("exp"));
    const sig = url.searchParams.get("sig")!;
    expect(s.verify("qc-photos", "orders/a/b.webp", exp, sig)).toBe(true);
    expect(s.verify("qc-photos", "orders/a/other.webp", exp, sig)).toBe(false);
    expect(s.verify("qc-photos", "orders/a/b.webp", exp - 7200, s.sign("qc-photos", "orders/a/b.webp", exp - 7200))).toBe(false);
    await expect(s.upload("qc-photos", "../escape.webp", Buffer.from(""), "image/webp")).rejects.toThrow(/Unsafe/);
  });
});

describe("purchasing partners", () => {
  it("manual partner leaves the order in the admin queue", async () => {
    const p = new ManualPartner();
    expect(await p.submitOrder()).toEqual({ partnerOrderId: null });
    expect(await p.getStatus()).toBe("pending");
  });

  it("API partner skeleton submits and reads status", async () => {
    server.use(
      http.post("https://partner.test/orders", () => HttpResponse.json({ id: "P-1" })),
      http.get("https://partner.test/orders/P-1", () => HttpResponse.json({ status: "purchased" })),
      http.get("https://partner.test/orders/P-2", () => HttpResponse.json({ status: "weird" })),
    );
    const p = new ApiPartner({ baseUrl: "https://partner.test", apiKey: "k" });
    expect(await p.submitOrder({ orderId: "o", orderNumber: "FB-1", shippingMethod: "air", lines: [] })).toEqual({ partnerOrderId: "P-1" });
    expect(await p.getStatus("P-1")).toBe("purchased");
    expect(await p.getStatus("P-2")).toBe("pending");
  });
});
