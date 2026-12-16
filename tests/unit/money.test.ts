import { describe, expect, it } from "vitest";
import { assertMinor, formatMoney, parseMajor, roundUpTo } from "@/lib/money";

describe("parseMajor", () => {
  it.each([
    ["12.50", 1250],
    ["0.1", 10],
    ["1,234.56", 123456],
    ["7", 700],
    ["-3.05", -305],
  ])("parses %s", (input, minor) => expect(parseMajor(input)).toBe(minor));

  it("avoids float error", () => {
    expect(parseMajor("0.29")).toBe(29); // 0.29 * 100 = 28.999999999999996 in floats
  });

  it.each(["", "abc", "1.234", "1.2.3"])("rejects %j", (input) => {
    expect(() => parseMajor(input)).toThrow();
  });
});

describe("formatMoney", () => {
  it("formats cedis", () => {
    expect(formatMoney(123450, "GHS")).toMatch(/1,234\.50/);
  });
  it("rejects non-integers", () => {
    expect(() => formatMoney(1.5)).toThrow();
  });
});

describe("roundUpTo", () => {
  it("rounds up to whole cedis", () => {
    expect(roundUpTo(12301, 100)).toBe(12400);
    expect(roundUpTo(12300, 100)).toBe(12300);
  });
  it("rejects bad step", () => {
    expect(() => roundUpTo(100, 0)).toThrow();
  });
  it("assertMinor accepts integers", () => {
    expect(() => assertMinor(5)).not.toThrow();
  });
});
