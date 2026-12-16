import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

function secret(): string {
  const e = env();
  if (e.RECEIPT_LINK_SECRET) return e.RECEIPT_LINK_SECRET;
  if (e.NODE_ENV === "production" && !e.DEV_TOOLS) throw new Error("RECEIPT_LINK_SECRET is required in production");
  return "fabra-dev-receipt-links";
}

export function receiptSignature(reference: string): string {
  return createHmac("sha256", secret()).update(`receipt:${reference}`).digest("base64url").slice(0, 32);
}

export function verifyReceiptSignature(reference: string, sig: string | null): boolean {
  if (!sig) return false;
  const a = Buffer.from(receiptSignature(reference));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Public link to a payment's PDF receipt (safe to send on WhatsApp: unguessable, no login). */
export function receiptUrl(reference: string): string {
  return new URL(`/receipts/${encodeURIComponent(reference)}?sig=${receiptSignature(reference)}`, env().APP_URL).toString();
}

/** HMAC for other public links (e.g. lead payment pages): purpose-bound so links can't be swapped. */
export function linkSignature(purpose: string, value: string): string {
  return createHmac("sha256", secret()).update(`${purpose}:${value}`).digest("base64url").slice(0, 32);
}

export function verifyLinkSignature(purpose: string, value: string, sig: string | null | undefined): boolean {
  if (!sig) return false;
  const a = Buffer.from(linkSignature(purpose, value));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
