import { createHmac, timingSafeEqual } from "node:crypto";

/** Paystack: x-paystack-signature = HMAC-SHA512(raw body, secret key), hex. */
export function signPaystack(body: string, secretKey: string): string {
  return createHmac("sha512", secretKey).update(body).digest("hex");
}

export function verifyPaystackSignature(body: string, signature: string | null, secretKey: string): boolean {
  if (!signature || !secretKey) return false;
  const expected = Buffer.from(signPaystack(body, secretKey), "hex");
  let given: Buffer;
  try {
    given = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}
