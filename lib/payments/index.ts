import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { MockPaymentProvider } from "./mock";
import { PaystackProvider } from "./paystack";
import type { PaymentProvider } from "./types";

/** Secret used to sign mock webhooks in dev/tests. Live mode uses PAYSTACK_SECRET_KEY. */
export const MOCK_WEBHOOK_SECRET = "sk_test_fabra_mock_only";

export function webhookSecret(): string {
  const e = env();
  return e.PAYSTACK_MODE === "live" ? e.PAYSTACK_SECRET_KEY : MOCK_WEBHOOK_SECRET;
}

export interface MockRaw {
  mockOutcome?: "success" | "failed";
}

let cached: PaymentProvider | undefined;

export function getPaymentProvider(): PaymentProvider {
  if (cached) return cached;
  const e = env();
  cached =
    e.PAYSTACK_MODE === "live"
      ? new PaystackProvider({ secretKey: e.PAYSTACK_SECRET_KEY })
      : new MockPaymentProvider({
          lookup: async (reference) => {
            const [row] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference)).limit(1);
            if (!row) return null;
            return { amountMinor: row.amountMinor, currency: row.currency, outcome: (row.raw as MockRaw | null)?.mockOutcome ?? null };
          },
        });
  return cached;
}
