import type { InitializeInput, PaymentProvider, RefundInput, VerifiedTransaction } from "./types";

/**
 * Mock Paystack for dev/tests. Checkout happens on /dev/checkout; the outcome the tester picks
 * is recorded through `recordOutcome` and returned by `verify`, exactly like Paystack would.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock" as const;

  constructor(
    private readonly cfg: {
      lookup: (reference: string) => Promise<{ amountMinor: number; currency: string; outcome: "success" | "failed" | null } | null>;
    },
  ) {}

  async initialize(input: InitializeInput) {
    // Same-origin path so it works on any port; the mock page always returns to /checkout/callback.
    return { authorizationUrl: `/dev/checkout?${new URLSearchParams({ reference: input.reference })}` };
  }

  async verify(reference: string): Promise<VerifiedTransaction> {
    const row = await this.cfg.lookup(reference);
    if (!row) throw new Error(`Mock transaction ${reference} not found`);
    const status = row.outcome ?? "pending";
    return {
      reference,
      status,
      amountMinor: row.amountMinor,
      currency: row.currency,
      channel: status === "success" ? "mobile_money" : null,
      providerTransactionId: `mock_${reference}`,
      paidAt: status === "success" ? new Date() : null,
      raw: { mock: true, reference, status },
    };
  }

  async refund(input: RefundInput) {
    return { providerRefundId: `mock_refund_${input.providerTransactionId}_${input.amountMinor ?? "full"}`, status: "processed" as const };
  }
}
