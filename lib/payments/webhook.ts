import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { confirmPayment } from "@/lib/orders/service";
import { getPaymentProvider, webhookSecret } from "./index";
import { handleRefundEvent } from "./refunds";
import { verifyPaystackSignature } from "./signature";
import { paystackEventSchema } from "./types";

export interface WebhookResult {
  status: number;
  body: { ok: boolean; result?: string; error?: string };
}

/** Events that carry a transaction reference we should re-verify. */
const CHARGE_EVENTS = new Set(["charge.success", "charge.failed"]);

/**
 * Paystack webhook: check the HMAC-SHA512 signature over the raw body, record the event once
 * (webhook_events unique key), then re-verify the transaction with the Verify API before any
 * money-related change. Returns 200 for everything we've safely stored so Paystack stops retrying;
 * 500 on processing errors so it retries (the event row stays unprocessed and is picked up again).
 */
export async function handlePaystackWebhook(rawBody: string, signature: string | null): Promise<WebhookResult> {
  if (!verifyPaystackSignature(rawBody, signature, webhookSecret())) {
    logger.warn("paystack webhook with a bad signature");
    return { status: 401, body: { ok: false, error: "invalid signature" } };
  }
  let event;
  try {
    event = paystackEventSchema.parse(JSON.parse(rawBody));
  } catch {
    return { status: 400, body: { ok: false, error: "invalid payload" } };
  }
  const isRefund = event.event.startsWith("refund.");
  const d = event.data as Record<string, unknown>;
  // Refund events have no id: key them by transaction, amount and refund reference.
  const eventId = isRefund
    ? `${event.event}:${String(d.transaction_reference ?? "none")}:${String(d.amount ?? "")}:${String(d.refund_reference ?? "")}`
    : `${event.event}:${event.data.id ?? event.data.reference ?? "none"}`;

  await db.insert(schema.webhookEvents).values({ provider: "paystack", eventId, payload: event }).onConflictDoNothing();
  const [row] = await db
    .select()
    .from(schema.webhookEvents)
    .where(and(eq(schema.webhookEvents.provider, "paystack"), eq(schema.webhookEvents.eventId, eventId)));
  if (row?.processedAt) return { status: 200, body: { ok: true, result: "duplicate" } };

  try {
    let result = "ignored";
    if (CHARGE_EVENTS.has(event.event) && event.data.reference) {
      const verified = await getPaymentProvider().verify(event.data.reference);
      result = (await confirmPayment(verified, { type: "webhook", id: eventId })).outcome;
    } else if (isRefund) {
      result = await handleRefundEvent(event.event, d);
    }
    await db
      .update(schema.webhookEvents)
      .set({ processedAt: new Date() })
      .where(and(eq(schema.webhookEvents.id, row!.id), isNull(schema.webhookEvents.processedAt)));
    logger.info({ eventId, result }, "paystack webhook processed");
    return { status: 200, body: { ok: true, result } };
  } catch (err) {
    logger.error({ eventId, err: (err as Error).message }, "paystack webhook failed");
    return { status: 500, body: { ok: false, error: "processing failed" } };
  }
}
