import { describe, expect, it } from "vitest";
import { addHours, formatRemaining, isQuoteExpired } from "@/lib/quotes/time";

describe("quote time helpers", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it("adds hours", () => expect(addHours(now, 24).toISOString()).toBe("2026-12-17T12:00:00.000Z"));
  it.each([
    [addHours(now, 23.25), "23h 15m"],
    [new Date(now.getTime() + 45 * 60_000), "45m"],
    [now, "expired"],
    [new Date(now.getTime() - 1), "expired"],
  ])("formats %s", (at, text) => expect(formatRemaining(at, now)).toBe(text));
});

describe("isQuoteExpired", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it("checks status and time", () => {
    expect(isQuoteExpired({ status: "active", expiresAt: addHours(now, 1) }, now)).toBe(false);
    expect(isQuoteExpired({ status: "expired", expiresAt: addHours(now, 1) }, now)).toBe(true);
    expect(isQuoteExpired({ status: "active", expiresAt: now }, now)).toBe(true);
  });
});
