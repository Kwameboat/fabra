import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { loadPricingConfig } from "@/lib/config/pricing";
import { trackServer } from "@/lib/analytics/server";
import { addCredit, lockCredits } from "@/lib/credits/service";
import { markLeadPaid } from "@/lib/shipping/leads";
import { db, schema } from "@/lib/db";
import { afterCommit, runTx } from "@/lib/db/tx";
import { publish } from "@/lib/jobs";
import { logger } from "@/lib/logger";
import { orderNumberLabel, paymentReference } from "@/lib/payments/reference";
import type { VerifiedTransaction } from "@/lib/payments/types";
import { checkoutTotals } from "@/lib/pricing/delivery";
import { isQuoteExpired } from "@/lib/quotes/time";
import { assertTransition, previousStatusAfter, type OrderStatus } from "./state-machine";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Order = typeof schema.orders.$inferSelect;
type ActorType = (typeof schema.actorType.enumValues)[number];
export interface Actor {
  type: ActorType;
  id?: string | null;
}

export class CheckoutError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_FOUND" | "QUOTE_EXPIRED" | "QUOTE_CLOSED" | "BAD_DELIVERY",
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}

/**
 * Moves a locked order to `to`, enforcing the state machine and writing the audit event.
 * The customer's WhatsApp update is published once the transaction commits (see runTx).
 */
export async function applyTransition(tx: Tx, order: Order, to: OrderStatus, actor: Actor, note?: string, extra: Partial<Order> = {}) {
  assertTransition(order.status, to, { balanceDueMinor: extra.balanceDueMinor ?? order.balanceDueMinor, previousStatus: order.previousStatus });
  const [updated] = await tx
    .update(schema.orders)
    .set({ ...extra, status: to, previousStatus: previousStatusAfter(order.status, to, order.previousStatus), updatedAt: new Date() })
    .where(eq(schema.orders.id, order.id))
    .returning();
  await tx.insert(schema.orderEvents).values({ orderId: order.id, fromStatus: order.status, toStatus: to, actorType: actor.type, actorId: actor.id ?? null, note });
  afterCommit(tx, () => publish("order/status.changed", { orderId: order.id, to }));
  return updated!;
}

/** Locks the order row and applies a status change (staff tools, jobs, partner callbacks). */
export async function transitionOrder(orderId: string, to: OrderStatus, actor: Actor, note?: string): Promise<Order> {
  return runTx(async (tx) => {
    const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).for("update");
    if (!order) throw new CheckoutError("Order not found", "NOT_FOUND");
    return applyTransition(tx, order, to, actor, note);
  });
}

export type DeliveryChoice = { method: "pickup"; pickupLocationId: string } | { method: "delivery"; addressId: string };

export interface StartCheckoutResult {
  orderId: string;
  orderNumber: number;
  /** Set when a new payment attempt was created; absent when the order is already paid. */
  payment?: { reference: string; amountMinor: number };
  /** Store credit that will be used when this payment is confirmed. */
  creditAppliedMinor?: number;
}

/**
 * Turns an active quote into an order awaiting payment and opens a payment attempt.
 * Re-running for the same quote reuses its order (one order per quote) with a fresh reference.
 * Anonymous quotes are claimed by the signed-in customer here.
 */
export async function startCheckout(userId: string, quoteId: string, delivery: DeliveryChoice, opts: { useCredit?: boolean } = {}): Promise<StartCheckoutResult> {
  const config = await loadPricingConfig();
  return runTx(async (tx) => {
    const [quote] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, quoteId)).for("update");
    if (!quote || (quote.userId && quote.userId !== userId)) throw new CheckoutError("We couldn't find that quote.", "NOT_FOUND");

    const [existing] = await tx.select().from(schema.orders).where(eq(schema.orders.quoteId, quoteId)).for("update");
    if (existing && existing.status !== "AWAITING_PAYMENT") return { orderId: existing.id, orderNumber: existing.number };
    if (quote.status !== "active") throw new CheckoutError("This quote can no longer be paid. Please get a new price.", "QUOTE_CLOSED");
    if (isQuoteExpired(quote)) throw new CheckoutError("This quote has expired. Prices and rates change, so please get a fresh quote.", "QUOTE_EXPIRED");

    if (!quote.userId) {
      await tx.update(schema.quotes).set({ userId }).where(eq(schema.quotes.id, quoteId));
      if (quote.quoteRequestId) await tx.update(schema.quoteRequests).set({ userId }).where(eq(schema.quoteRequests.id, quote.quoteRequestId));
    }

    let region: string | null = null;
    if (delivery.method === "pickup") {
      const [loc] = await tx
        .select({ id: schema.pickupLocations.id })
        .from(schema.pickupLocations)
        .where(and(eq(schema.pickupLocations.id, delivery.pickupLocationId), eq(schema.pickupLocations.active, true)));
      if (!loc) throw new CheckoutError("Please choose a pickup point.", "BAD_DELIVERY");
    } else {
      const [addr] = await tx
        .select({ region: schema.addresses.region })
        .from(schema.addresses)
        .where(and(eq(schema.addresses.id, delivery.addressId), eq(schema.addresses.userId, userId)));
      if (!addr) throw new CheckoutError("Please choose a delivery address.", "BAD_DELIVERY");
      region = addr.region;
    }
    const totals = checkoutTotals(quote.totalMinor, region ? { method: "delivery", region } : { method: "pickup" }, config);
    const fields = {
      deliveryMethod: delivery.method,
      pickupLocationId: delivery.method === "pickup" ? delivery.pickupLocationId : null,
      addressId: delivery.method === "delivery" ? delivery.addressId : null,
      // Delivery fee including its share of the payment fee and rounding.
      deliveryFeeMinor: totals.totalMinor - totals.quoteTotalMinor,
      totalMinor: totals.totalMinor,
    };

    let order: Order;
    if (existing) {
      [order] = (await tx.update(schema.orders).set({ ...fields, updatedAt: new Date() }).where(eq(schema.orders.id, existing.id)).returning()) as [Order];
    } else {
      [order] = (await tx.insert(schema.orders).values({ ...fields, userId, quoteId, status: "AWAITING_PAYMENT", currency: quote.currency }).returning()) as [Order];
      const items = await tx.select({ id: schema.quoteItems.id }).from(schema.quoteItems).where(eq(schema.quoteItems.quoteId, quoteId));
      await tx.insert(schema.orderItems).values(items.map((it) => ({ orderId: order.id, quoteItemId: it.id })));
      await tx.insert(schema.orderEvents).values({ orderId: order.id, fromStatus: "QUOTED", toStatus: "AWAITING_PAYMENT", actorType: "customer", actorId: userId, note: "Checkout started" });
    }

    const reference = paymentReference(order.number);
    // Store credit: reserved now, taken when the payment is confirmed (re-checked then).
    const credit = opts.useCredit ? Math.min(await lockCredits(tx, userId), order.totalMinor) : 0;
    if (credit > 0 && credit === order.totalMinor) {
      // Fully paid with credit: no Paystack payment at all.
      const [payment] = await tx
        .insert(schema.payments)
        .values({ orderId: order.id, kind: "initial", reference, amountMinor: credit, currency: order.currency, status: "success", channel: "credit", paidAt: new Date(), raw: { creditAppliedMinor: credit } })
        .returning();
      await addCredit(tx, { userId, amountMinor: -credit, reason: `Paid order ${orderNumberLabel(order.number)}`, orderId: order.id });
      await markPaid(tx, order, payment!, { type: "customer", id: userId }, new Date(), 0);
      return { orderId: order.id, orderNumber: order.number, creditAppliedMinor: credit };
    }
    const amountMinor = order.totalMinor - credit;
    await tx.insert(schema.payments).values({ orderId: order.id, kind: "initial", reference, amountMinor, currency: order.currency, raw: credit ? { creditAppliedMinor: credit } : null });
    return { orderId: order.id, orderNumber: order.number, payment: { reference, amountMinor }, creditAppliedMinor: credit };
  });
}

/**
 * Moves an order to PAID: any shortfall (an older, smaller payment attempt, or credit that was no
 * longer available) becomes balance due; the quote is converted and bought items leave the cart.
 */
async function markPaid(tx: Tx, order: Order, payment: typeof schema.payments.$inferSelect, actor: Actor, paidAt: Date, creditUsed: number) {
  afterCommit(tx, async () => trackServer("order_paid", order.userId, { totalMinor: order.totalMinor, creditUsedMinor: creditUsed, channel: payment.channel }));
  const shortfall = Math.max(0, order.totalMinor - payment.amountMinor - creditUsed);
  await applyTransition(tx, order, "PAID", actor, `Payment ${payment.reference} confirmed${creditUsed ? ` (${(creditUsed / 100).toFixed(2)} GHS store credit used)` : ""}`, { paidAt, balanceDueMinor: order.balanceDueMinor + shortfall });
  await tx.update(schema.quotes).set({ status: "converted" }).where(eq(schema.quotes.id, order.quoteId));
  const items = await tx
    .select({ platform: schema.quoteItems.platform, productId: schema.quoteItems.productId, skuId: schema.quoteItems.skuId })
    .from(schema.quoteItems)
    .where(eq(schema.quoteItems.quoteId, order.quoteId));
  if (items.length) {
    await tx.delete(schema.cartItems).where(
      and(
        eq(schema.cartItems.userId, order.userId),
        inArray(sql`(${schema.cartItems.platform}::text || ':' || ${schema.cartItems.productId} || ':' || coalesce(${schema.cartItems.skuId}, ''))`, items.map((i) => `${i.platform}:${i.productId}:${i.skuId ?? ""}`)),
      ),
    );
  }
}

export type ConfirmOutcome = "paid" | "already" | "duplicate" | "failed" | "pending" | "mismatch" | "unknown";

/**
 * Applies a verified transaction (from the Verify API, never from the webhook body alone).
 * Idempotent: a payment that is already successful is left as it is.
 */
export async function confirmPayment(v: VerifiedTransaction, actor: Actor): Promise<{ outcome: ConfirmOutcome; orderId?: string | null }> {
  return runTx(async (tx) => {
    const [payment] = await tx.select().from(schema.payments).where(eq(schema.payments.reference, v.reference)).for("update");
    if (!payment) {
      logger.warn({ reference: v.reference }, "payment reference not found");
      return { outcome: "unknown" as const };
    }
    const orderId = payment.orderId;
    if (payment.status === "success") return { outcome: "already" as const, orderId };
    if (v.status === "pending") return { outcome: "pending" as const, orderId };
    const raw = { ...((payment.raw as object | null) ?? {}), verified: v.raw };
    if (v.status !== "success") {
      await tx.update(schema.payments).set({ status: v.status, raw, updatedAt: new Date() }).where(eq(schema.payments.id, payment.id));
      return { outcome: "failed" as const, orderId };
    }
    if (v.amountMinor !== payment.amountMinor || v.currency !== payment.currency) {
      logger.error({ reference: v.reference, expected: payment.amountMinor, got: v.amountMinor, currency: v.currency }, "payment amount/currency mismatch");
      await tx.update(schema.payments).set({ raw: { ...raw, mismatch: true }, updatedAt: new Date() }).where(eq(schema.payments.id, payment.id));
      return { outcome: "mismatch" as const, orderId };
    }

    await tx
      .update(schema.payments)
      .set({ status: "success", channel: v.channel, providerTransactionId: v.providerTransactionId, paidAt: v.paidAt ?? new Date(), raw, updatedAt: new Date() })
      .where(eq(schema.payments.id, payment.id));
    if (!orderId) {
      // Shipping-lead deposit or full payment: the lead is booked.
      if (payment.kind === "lead" && payment.leadId) await markLeadPaid(tx, payment.leadId);
      return { outcome: "paid" as const, orderId };
    }

    const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).for("update");
    if (!order) return { outcome: "unknown" as const };

    if (payment.kind === "balance") {
      const balanceDueMinor = Math.max(0, order.balanceDueMinor - payment.amountMinor);
      await tx.update(schema.orders).set({ balanceDueMinor, updatedAt: new Date() }).where(eq(schema.orders.id, order.id));
      await tx.insert(schema.orderEvents).values({ orderId, fromStatus: order.status, toStatus: order.status, actorType: actor.type, actorId: actor.id ?? null, note: `Balance payment ${payment.reference} received` });
      return { outcome: "paid" as const, orderId };
    }

    if (order.status !== "AWAITING_PAYMENT") {
      // Paid twice (e.g. two tabs) or after cancellation: keep the money on record for a refund.
      await tx.insert(schema.orderEvents).values({ orderId, fromStatus: order.status, toStatus: order.status, actorType: actor.type, actorId: actor.id ?? null, note: `Extra payment ${payment.reference} received; refund it` });
      logger.warn({ orderId, reference: payment.reference }, "duplicate payment on order");
      // No credit was taken for it, so none of it can be refunded as credit.
      if ((raw as { creditAppliedMinor?: number }).creditAppliedMinor) await tx.update(schema.payments).set({ raw: { ...raw, creditAppliedMinor: 0 } }).where(eq(schema.payments.id, payment.id));
      return { outcome: "duplicate" as const, orderId };
    }

    // Store credit reserved at checkout is taken now (only as much as is still available).
    const reserved = (payment.raw as { creditAppliedMinor?: number } | null)?.creditAppliedMinor ?? 0;
    let creditUsed = 0;
    if (reserved > 0) {
      creditUsed = Math.min(reserved, await lockCredits(tx, order.userId));
      if (creditUsed > 0) await addCredit(tx, { userId: order.userId, amountMinor: -creditUsed, reason: `Paid order ${orderNumberLabel(order.number)}`, orderId: order.id });
      // Refunds and reports read the credit actually used from the payment.
      if (creditUsed !== reserved) await tx.update(schema.payments).set({ raw: { ...raw, creditAppliedMinor: creditUsed } }).where(eq(schema.payments.id, payment.id));
    }
    await markPaid(tx, order, payment, actor, v.paidAt ?? new Date(), creditUsed);
    return { outcome: "paid" as const, orderId };
  });
}
