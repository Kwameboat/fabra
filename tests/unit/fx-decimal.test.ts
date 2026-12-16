import { describe, expect, it } from "vitest";
import { applyBps, ceilDiv, convertMinor, rateToScaled } from "@/lib/fx/decimal";

describe("fx decimal maths", () => {
  it("parses rates exactly", () => {
    expect(rateToScaled("2.05")).toBe(20_500_000_000n);
    expect(rateToScaled("14")).toBe(140_000_000_000n);
    expect(() => rateToScaled("0")).toThrow(/positive/);
    expect(() => rateToScaled("-1")).toThrow();
    expect(() => rateToScaled("1.12345678901")).toThrow();
  });

  it("converts and rounds up", () => {
    expect(convertMinor(100, "2.05")).toBe(205);
    expect(convertMinor(1, "0.333")).toBe(1);
    expect(convertMinor(0, "2.05")).toBe(0);
    expect(convertMinor(3700, "2.05", 300)).toBe(7813);
    expect(() => convertMinor(-1, "1")).toThrow();
    expect(() => convertMinor(1.5, "1")).toThrow();
  });

  it("applies basis points", () => {
    expect(applyBps(10_000, 195)).toBe(195);
    expect(applyBps(1, 1)).toBe(1);
    expect(() => applyBps(1, -1)).toThrow();
    expect(() => applyBps(-1, 1)).toThrow();
  });

  it("ceilDiv", () => {
    expect(ceilDiv(7n, 2n)).toBe(4n);
    expect(ceilDiv(0n, 2n)).toBe(0n);
    expect(() => ceilDiv(1n, 0n)).toThrow();
  });
});
