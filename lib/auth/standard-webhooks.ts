import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a Standard Webhooks signature (https://www.standardwebhooks.com), the format
 * Supabase Auth hooks use. Secret format: "v1,whsec_<base64>" (or "whsec_<base64>").
 */
export function verifyStandardWebhook(opts: {
  secret: string;
  body: string;
  headers: { id: string | null; timestamp: string | null; signature: string | null };
  toleranceSeconds?: number;
  now?: Date;
}): boolean {
  const { id, timestamp, signature } = opts.headers;
  if (!id || !timestamp || !signature || !opts.secret) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSec - ts) > (opts.toleranceSeconds ?? 300)) return false;

  const key = Buffer.from(opts.secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${opts.body}`).digest();

  // Header may hold several space-separated "v1,<base64>" signatures (key rotation).
  return signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Signs a payload; used by tests and the local mock. */
export function signStandardWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}
