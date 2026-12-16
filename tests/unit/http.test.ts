import { describe, expect, it } from "vitest";
import { isSameOrigin } from "@/lib/http";

const req = (headers: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers });

describe("isSameOrigin", () => {
  it("accepts same-origin posts and requests without an Origin header", () => {
    expect(isSameOrigin(req({ origin: "http://localhost:3000", host: "localhost:3000" }))).toBe(true);
    expect(isSameOrigin(req({ host: "localhost:3000" }))).toBe(true);
    expect(isSameOrigin(req({ origin: "https://fabra.example", host: "internal:3000", "x-forwarded-host": "fabra.example" }))).toBe(true);
  });

  it("rejects cross-site posts", () => {
    expect(isSameOrigin(req({ origin: "https://evil.example", host: "fabra.example" }))).toBe(false);
    expect(isSameOrigin(req({ origin: "null", host: "fabra.example" }))).toBe(false);
  });
});
