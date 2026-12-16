import { z } from "zod";
import type { InitializeInput, PaymentProvider, RefundInput, VerifiedTransaction } from "./types";

const BASE = "https://api.paystack.co";

const envelope = z.object({ status: z.boolean(), message: z.string(), data: z.unknown() });

const initData = z.object({ authorization_url: z.string().url(), reference: z.string() });
const verifyData = z.object({
  id: z.union([z.number(), z.string()]),
  status: z.string(),
  reference: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  channel: z.string().nullable().optional(),
  paid_at: z.string().nullable().optional(),
});
const refundData = z.object({ id: z.union([z.number(), z.string()]), status: z.string() });

/** Paystack REST client (Initialize Transaction, Verify Transaction, Refund). */
export class PaystackProvider implements PaymentProvider {
  readonly name = "paystack" as const;
  constructor(private readonly cfg: { secretKey: string; fetchImpl?: typeof fetch }) {}

  private async call<T extends z.ZodTypeAny>(path: string, schema: T, init?: { method?: string; body?: unknown }) {
    const res = await (this.cfg.fetchImpl ?? fetch)(`${BASE}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${this.cfg.secretKey}`, "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Paystack ${path} failed (${res.status}): ${(json as { message?: string }).message ?? "unknown error"}`);
    const parsed = envelope.parse(json);
    if (!parsed.status) throw new Error(`Paystack ${path}: ${parsed.message}`);
    return schema.parse(parsed.data) as z.infer<T>;
  }

  async initialize(input: InitializeInput) {
    const data = await this.call("/transaction/initialize", initData, {
      method: "POST",
      body: {
        email: input.email,
        amount: input.amountMinor,
        currency: input.currency,
        reference: input.reference,
        callback_url: input.callbackUrl,
        channels: ["mobile_money", "card"],
        metadata: input.metadata,
      },
    });
    return { authorizationUrl: data.authorization_url };
  }

  async verify(reference: string): Promise<VerifiedTransaction> {
    const d = await this.call(`/transaction/verify/${encodeURIComponent(reference)}`, verifyData);
    const status = ["success", "failed", "abandoned"].includes(d.status) ? (d.status as VerifiedTransaction["status"]) : "pending";
    return {
      reference: d.reference,
      status,
      amountMinor: d.amount,
      currency: d.currency,
      channel: d.channel ?? null,
      providerTransactionId: String(d.id),
      paidAt: d.paid_at ? new Date(d.paid_at) : null,
      raw: d,
    };
  }

  async refund(input: RefundInput) {
    const d = await this.call("/refund", refundData, {
      method: "POST",
      body: {
        transaction: input.providerTransactionId,
        ...(input.amountMinor ? { amount: input.amountMinor } : {}),
        currency: input.currency,
        merchant_note: input.reason,
      },
    });
    return { providerRefundId: String(d.id), status: d.status === "processed" ? ("processed" as const) : ("pending" as const) };
  }
}
