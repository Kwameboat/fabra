import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

/**
 * AES-256-GCM for small server-side secrets (authenticator secrets, relayed login codes).
 * The key is derived from RECEIPT_LINK_SECRET, which the deploy guide already says never to change.
 */
function key(): Buffer {
  const e = env();
  const base = e.RECEIPT_LINK_SECRET || (e.NODE_ENV === "production" && !e.DEV_TOOLS ? "" : "fabra-dev-receipt-links");
  if (!base) throw new Error("RECEIPT_LINK_SECRET is required in production");
  return createHash("sha256").update(`fabra-vault:v1:${base}`).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function open(sealed: string): string {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unknown sealed format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
