import { describe, expect, it } from "vitest";
import { signStandardWebhook, verifyStandardWebhook } from "@/lib/auth/standard-webhooks";

const secret = `v1,whsec_${Buffer.from("super-secret-key-for-tests").toString("base64")}`;
const body = JSON.stringify({ user: { id: "u1", phone: "233241234567" }, sms: { otp: "123456" } });
const now = new Date("2026-12-16T12:00:00Z");
const ts = Math.floor(now.getTime() / 1000);

function headers(overrides: Partial<{ id: string; timestamp: string; signature: string }> = {}) {
  return {
    id: "msg_1",
    timestamp: String(ts),
    signature: signStandardWebhook(secret, "msg_1", ts, body),
    ...overrides,
  };
}

describe("verifyStandardWebhook", () => {
  it("accepts a valid signature", () => {
    expect(verifyStandardWebhook({ secret, body, headers: headers(), now })).toBe(true);
  });

  it("accepts when one of several signatures matches (key rotation)", () => {
    const h = headers();
    expect(verifyStandardWebhook({ secret, body, headers: { ...h, signature: `v1,AAAA ${h.signature}` }, now })).toBe(true);
  });

  it("works with a secret without the v1, prefix", () => {
    expect(verifyStandardWebhook({ secret: secret.replace(/^v1,/, ""), body, headers: headers(), now })).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifyStandardWebhook({ secret, body: body.replace("123456", "000000"), headers: headers(), now })).toBe(false);
  });

  it("rejects old timestamps (replay)", () => {
    const old = ts - 3600;
    const h = { id: "msg_1", timestamp: String(old), signature: signStandardWebhook(secret, "msg_1", old, body) };
    expect(verifyStandardWebhook({ secret, body, headers: h, now })).toBe(false);
  });

  it.each([
    [{ id: null }],
    [{ timestamp: null }],
    [{ signature: null }],
    [{ timestamp: "abc" }],
    [{ signature: "v2,abc" }],
    [{ signature: "v1," }],
  ])("rejects bad headers %j", (bad) => {
    expect(verifyStandardWebhook({ secret, body, headers: { ...headers(), ...bad } as never, now })).toBe(false);
  });

  it("rejects an empty secret", () => {
    expect(verifyStandardWebhook({ secret: "", body, headers: headers(), now })).toBe(false);
  });
});
