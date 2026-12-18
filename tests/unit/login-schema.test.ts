import { describe, expect, it } from "vitest";
import { safeNext, sendCodeSchema, verifyCodeSchema } from "@/lib/auth/login-schema";

describe("sendCodeSchema", () => {
  it("normalises the phone and requires consent", () => {
    expect(sendCodeSchema.parse({ phone: "024 123 4567", consent: "on" }).phone).toBe("+233241234567");
    expect(sendCodeSchema.safeParse({ phone: "0241234567" }).success).toBe(false);
  });
  it("rejects invalid phones with a friendly message", () => {
    const r = sendCodeSchema.safeParse({ phone: "123", consent: "on" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/valid WhatsApp number/);
  });
});

describe("verifyCodeSchema", () => {
  it("accepts six digits", () => {
    expect(verifyCodeSchema.safeParse({ phone: "+233241234567", code: " 123456 " }).success).toBe(true);
  });
  it.each(["12345", "abcdef", "1234567"])("rejects %s", (code) => {
    expect(verifyCodeSchema.safeParse({ phone: "+233241234567", code }).success).toBe(false);
  });
});

describe("safeNext", () => {
  it.each([
    [undefined, "/"],
    ["", "/"],
    ["/orders", "/orders"],
    ["/orders?x=1", "/orders?x=1"],
    ["https://evil.com", "/"],
    ["//evil.com", "/"],
    ["/\\evil.com", "/"],
  ])("%j -> %s", (input, expected) => expect(safeNext(input)).toBe(expected));
});
