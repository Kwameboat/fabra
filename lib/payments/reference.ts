import { randomBytes } from "node:crypto";
import { BRAND } from "@/lib/brand";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Unique, unguessable payment reference, e.g. FB-100042-7KQ2MX. One per payment attempt. */
export function paymentReference(orderNumber: number, bytes: Uint8Array = randomBytes(6)): string {
  const rand = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${BRAND.orderNumberPrefix}${orderNumber}-${rand}`;
}

/** Customer-facing order number, e.g. FB-100042. */
export function orderNumberLabel(n: number): string {
  return `${BRAND.orderNumberPrefix}${n}`;
}

/** Paystack needs an email; customers sign in by phone, so we derive a non-deliverable one. */
export function paystackEmail(user: { email: string | null; phone: string }, domain: string): string {
  return user.email ?? `${user.phone.replace(/\D/g, "")}@noemail.${domain}`;
}
