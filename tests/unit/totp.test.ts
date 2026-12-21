import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateTotpSecret, otpauthUri, stepAt, totpAt, verifyTotp } from "@/lib/auth/totp/core";

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890" (8-digit vectors, last 6 digits).
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const VECTORS: [number, string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
];

describe("totp", () => {
  it("matches the RFC 6238 test vectors", () => {
    for (const [t, code] of VECTORS) expect(totpAt(RFC_SECRET, stepAt(t * 1000))).toBe(code);
  });

  it("round-trips base32", () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s))).toBe(s);
  });

  it("accepts the current and neighbouring steps, and refuses reuse", () => {
    const now = 1_766_000_000_000;
    const step = stepAt(now);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step), { now })).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2), { now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step), { now, lastStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", { now })).toBeNull();
  });

  it("builds an otpauth link", () => {
    const uri = otpauthUri("ABC", "+233241234567", "FaBraH");
    expect(uri).toBe("otpauth://totp/FaBraH%3A%2B233241234567?secret=ABC&issuer=FaBraH&algorithm=SHA1&digits=6&period=30");
  });
});
