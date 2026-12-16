import { z } from "zod";

export interface InitializeInput {
  reference: string;
  amountMinor: number;
  currency: "GHS";
  email: string;
  callbackUrl: string;
  metadata?: Record<string, string | number>;
}

export interface VerifiedTransaction {
  reference: string;
  status: "success" | "failed" | "abandoned" | "pending";
  amountMinor: number;
  currency: string;
  channel: string | null;
  providerTransactionId: string;
  paidAt: Date | null;
  raw: unknown;
}

export interface RefundInput {
  providerTransactionId: string;
  /** Omit for a full refund. */
  amountMinor?: number;
  currency: "GHS";
  reason: string;
}

export interface PaymentProvider {
  readonly name: "paystack" | "mock";
  initialize(input: InitializeInput): Promise<{ authorizationUrl: string }>;
  verify(reference: string): Promise<VerifiedTransaction>;
  refund(input: RefundInput): Promise<{ providerRefundId: string; status: "pending" | "processed" }>;
}

/** Paystack webhook envelope (only the fields we use). */
export const paystackEventSchema = z.object({
  event: z.string(),
  data: z
    .object({
      id: z.union([z.number(), z.string()]).optional(),
      reference: z.string().optional(),
      status: z.string().optional(),
      amount: z.union([z.number(), z.string()]).optional(),
      currency: z.string().optional(),
    })
    .passthrough(),
});
export type PaystackEvent = z.infer<typeof paystackEventSchema>;
