import { createHmac, timingSafeEqual } from "node:crypto";

/** Meta: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret), hex. */
export function signMeta(body: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}`;
}

export function verifyMetaSignature(body: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from(signMeta(body, appSecret));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Used for the signature in mock mode (local dev and tests) so the webhook can be exercised. */
export const MOCK_WHATSAPP_APP_SECRET = "whatsapp_mock_app_secret";
export const MOCK_WHATSAPP_VERIFY_TOKEN = "whatsapp_mock_verify_token";
