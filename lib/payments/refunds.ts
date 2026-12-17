import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { addCredit } from "@/lib/credits/service";
import { db, schema } from "@/lib/db";
import { afterCommit, runTx, type Tx } from "@/lib/db/tx";
import { publish } from "@/lib/jobs";
import { logger } from "@/lib/logger";
import { formatMoney } from "@/lib/money";
import { applyTransition, type Order } from "@/lib/orders/service";
import type { OrderStatus } from "@/lib/orders/state-machine";
import { getPaymentProvider } from "./index";
import { orderNumberLabel } from "./reference";

export class RefundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefundError";
  }
}

/**
 * - cancel: the order is cancelled and refunded (→ REFUND_PENDING → REFUNDED).
 * - partial: part of the order is refunded (e.g. one item out of stock); it then carries on
 *   (→ REFUND_PENDING → PARTIALLY_REFUNDED → back to where it was).
 * - none: money only, the order status doesn't change (extra payment, goodwill, after shipping).
 */
export type RefundOutcome = "cancel" | "partial" | "none";
/** original = back to the MoMo wallet or card through Paystack; credit = FaBraH store credit. */
export type RefundMethod = "original" | "credit";

export interface RefundRaw {
  outcome: RefundOutcome;
  method: RefundMethod;
  provider?: unknown;
}

type Payment = typeof schema.payments.$inferSelect;

/** Successful payments of an order with what can still be refunded on each. */
export async function refundablePayments(orderId: string, q: Pick<Tx, "select"> = db) {
  const rows = await q
    .select({
      p: schema.payments,
      refunded: sql<string>`coalesce((select sum(r.amount_minor) from refunds r where r.payment_id = "payments"."id" and r.status <> 'failed'), 0)`,
    })
    .from(schema.payments)
    .where(and(eq(schema.payments.orderId, orderId), eq(schema.payments.status, "success")));
  return rows.map(({ p, refunded }) => {
    // Credit used with a payment can be given back as credit (not to the card).
    const credit = (p.raw as { creditAppliedMinor?: number } | null)?.creditAppliedMinor ?? 0;
    const paidByCard = p.channel === "credit" ? 0 : p.amountMinor;
    const creditPart = p.channel === "credit" ? p.amountMinor : credit;
    const refundedMinor = Number(refunded);
    return { payment: p, refundedMinor, maxMinor: paidByCard + creditPart - refundedMinor, maxToOriginalMinor: Math.max(0, paidByCard - refundedMinor) };
  });
}

export interface IssueRefundInput {
  orderId: string;
  paymentId: string;
  amountMinor: number;
  reason: string;
  outcome: RefundOutcome;
  method: RefundMethod;
}

const REFUNDABLE_FOR_STATUS: OrderStatus[] = ["PAID", "PURCHASING", "PURCHASED", "AT_CHINA_WAREHOUSE", "QC_DONE", "ON_HOLD", "PROBLEM", "REFUND_PENDING", "PARTIALLY_REFUNDED"];

/**
 * Staff refund. Validates against what is left on the payment (pending and processed refunds
 * count), records the refund and pauses the order in one transaction, then calls Paystack. A
 * refund is only final when Paystack reports it processed (immediately in mock mode, otherwise
 * by webhook); credit refunds are final at once.
 */
export async function issueRefund(input: IssueRefundInput, staffId: string): Promise<{ refundId: string; status: "pending" | "processed" | "failed" }> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new RefundError("Enter an amount above zero.");
  if (!input.reason.trim()) throw new RefundError("Give a reason for the refund.");

  const { refundId, payment } = await runTx(async (tx) => {
    const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, input.orderId)).for("update");
    if (!order) throw new RefundError("Order not found");
    const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.id, input.paymentId)).for("update");
    if (!payment || payment.orderId !== order.id || payment.status !== "success") throw new RefundError("Choose a successful payment of this order.");
    const info = (await refundablePayments(order.id, tx)).find((r) => r.payment.id === payment.id)!;
    const max = input.method === "original" ? info.maxToOriginalMinor : info.maxMinor;
    if (input.amountMinor > max) {
      throw new RefundError(
        input.method === "original" && info.maxMinor > max
          ? `Only ${formatMoney(max)} can go back to the card or MoMo (the rest was paid with credit: refund it as credit).`
          : `Only ${formatMoney(max)} is left to refund on this payment.`,
      );
    }
    if (input.outcome !== "none") {
      if (!REFUNDABLE_FOR_STATUS.includes(order.status as OrderStatus)) throw new RefundError(`An order that is ${order.status} can only get a money-only refund (no status change).`);
      if (order.status !== "REFUND_PENDING") await applyTransition(tx, order, "REFUND_PENDING", { type: "staff", id: staffId }, `Refund of ${formatMoney(input.amountMinor)} started: ${input.reason.trim()}`);
    } else {
      await tx.insert(schema.orderEvents).values({ orderId: order.id, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: staffId, note: `Refund of ${formatMoney(input.amountMinor)} started (no status change): ${input.reason.trim()}` });
    }
    const raw: RefundRaw = { outcome: input.outcome, method: input.method };
    const [refund] = await tx
      .insert(schema.refunds)
      .values({ orderId: order.id, paymentId: payment.id, amountMinor: input.amountMinor, currency: payment.currency, reason: input.reason.trim(), status: "pending", createdBy: staffId, raw, providerRefundId: input.method === "credit" ? `credit:${crypto.randomUUID()}` : null })
      .returning({ id: schema.refunds.id });
    return { refundId: refund!.id, payment };
  });

  if (input.method === "credit") {
    await finalizeRefund(refundId, "processed");
    return { refundId, status: "processed" };
  }
  try {
    const res = await getPaymentProvider().refund({ providerTransactionId: payment.providerTransactionId ?? payment.reference, amountMinor: input.amountMinor, currency: "GHS", reason: input.reason.trim() });
    await db.update(schema.refunds).set({ providerRefundId: res.providerRefundId, raw: sql`${schema.refunds.raw} || ${JSON.stringify({ provider: res })}::jsonb` }).where(eq(schema.refunds.id, refundId));
    if (res.status === "processed") await finalizeRefund(refundId, "processed");
    return { refundId, status: res.status };
  } catch (err) {
    logger.error({ refundId, err: (err as Error).message }, "Paystack refund failed");
    await finalizeRefund(refundId, "failed", (err as Error).message);
    throw new RefundError(`Paystack refused the refund: ${(err as Error).message.slice(0, 200)}. Nothing was refunded; the order is waiting in Refund pending.`);
  }
}

/**
 * Marks a refund processed or failed (idempotent). Processed: credit refunds add store credit,
 * the customer gets a WhatsApp message, and once nothing else is pending the order moves on.
 */
export async function finalizeRefund(refundId: string, status: "processed" | "failed", error?: string): Promise<boolean> {
  return runTx(async (tx) => {
    const [refund] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId)).for("update");
    if (!refund || refund.status !== "pending") return false;
    const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, refund.orderId)).for("update");
    const raw = (refund.raw as RefundRaw | null) ?? { outcome: "none", method: "original" };
    await tx
      .update(schema.refunds)
      .set({ status, ...(error ? { raw: { ...raw, error: error.slice(0, 300) } } : {}) })
      .where(eq(schema.refunds.id, refund.id));
    if (status === "failed") {
      await tx.insert(schema.orderEvents).values({ orderId: order!.id, fromStatus: order!.status, toStatus: order!.status, actorType: "system", note: `Refund of ${formatMoney(refund.amountMinor)} failed${error ? `: ${error.slice(0, 120)}` : ""}` });
      return true;
    }
    if (raw.method === "credit") {
      await addCredit(tx, { userId: order!.userId, amountMinor: refund.amountMinor, reason: `Refund on order ${orderNumberLabel(order!.number)}: ${refund.reason}`, orderId: order!.id, createdBy: refund.createdBy });
    }
    afterCommit(tx, () => publish("order/refund.issued", { orderId: order!.id, amountMinor: refund.amountMinor, toCredit: raw.method === "credit" }));
    await settleOrderAfterRefund(tx, order!, raw.outcome);
    return true;
  });
}

async function settleOrderAfterRefund(tx: Tx, order: Order, outcome: RefundOutcome) {
  if (order.status !== "REFUND_PENDING" || outcome === "none") return;
  const [pending] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.refunds)
    .where(and(eq(schema.refunds.orderId, order.id), eq(schema.refunds.status, "pending")));
  if (pending!.n > 0) return;
  // The refund that paused the order decides where it goes: cancelled orders end as REFUNDED.
  const pausing = await tx
    .select({ raw: schema.refunds.raw })
    .from(schema.refunds)
    .where(and(eq(schema.refunds.orderId, order.id), ne(schema.refunds.status, "failed")));
  const cancel = pausing.some((r) => (r.raw as RefundRaw | null)?.outcome === "cancel");
  const system = { type: "system" as const };
  if (cancel) {
    await applyTransition(tx, order, "REFUNDED", system, "Refund completed", { balanceDueMinor: 0 });
    return;
  }
  const partly = await applyTransition(tx, order, "PARTIALLY_REFUNDED", system, "Partial refund completed");
  if (partly.previousStatus) await applyTransition(tx, partly, partly.previousStatus as OrderStatus, system, "Order continues after the partial refund");
}

/**
 * Paystack refund webhooks carry the transaction reference and amount (no refund id), so the
 * oldest pending refund of that payment with the same amount is the one being reported.
 */
export async function handleRefundEvent(event: string, data: { transaction_reference?: unknown; amount?: unknown; status?: unknown }): Promise<string> {
  const reference = typeof data.transaction_reference === "string" ? data.transaction_reference : null;
  const amount = Number(data.amount);
  if (!reference || !Number.isFinite(amount)) return "ignored";
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference));
  if (!payment) return "unknown";
  const [refund] = await db
    .select()
    .from(schema.refunds)
    .where(and(eq(schema.refunds.paymentId, payment.id), eq(schema.refunds.amountMinor, amount), inArray(schema.refunds.status, ["pending"])))
    .orderBy(schema.refunds.createdAt)
    .limit(1);
  if (!refund) return "no-pending-refund";
  if (event === "refund.processed") return (await finalizeRefund(refund.id, "processed")) ? "refund-processed" : "already";
  if (event === "refund.failed") return (await finalizeRefund(refund.id, "failed", "Paystack reported the refund failed")) ? "refund-failed" : "already";
  if (event === "refund.needs-attention") logger.warn({ refundId: refund.id }, "Paystack refund needs attention");
  return "pending";
}

export type { Payment };
