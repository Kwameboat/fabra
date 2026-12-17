import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import type { OrderStatus } from "@/lib/orders/state-machine";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import { receiptUrl } from "@/lib/receipts/link";
import type { AnyWhatsAppMessage, QueueInput } from "./whatsapp";
import type { TemplateName } from "@/lib/whatsapp/templates";

/** Which template a status change sends (statuses not listed send nothing). */
export const STATUS_TEMPLATE: Partial<Record<OrderStatus, TemplateName>> = {
  PAID: "payment_confirmed",
  PURCHASED: "order_purchased",
  AT_CHINA_WAREHOUSE: "order_received",
  QC_DONE: "qc_ready",
  SHIPPED: "shipped",
  ARRIVED_GHANA: "arrived_ghana",
  READY_FOR_PICKUP: "ready_for_pickup",
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
};

const appUrl = (path: string) => new URL(path, env().APP_URL).toString();

/** Builds the WhatsApp message for an order entering `to`, or null if that status sends nothing. */
export async function orderStatusMessage(orderId: string, to: OrderStatus): Promise<AnyWhatsAppMessage | null> {
  const template = STATUS_TEMPLATE[to];
  if (!template) return null;
  const [row] = await db
    .select({ order: schema.orders, quote: schema.quotes })
    .from(schema.orders)
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .where(eq(schema.orders.id, orderId));
  if (!row) return null;
  const { order, quote } = row;
  const label = orderNumberLabel(order.number);
  const base = { userId: order.userId, orderId, buttonUrlSuffix: `orders/${orderId}` };

  switch (template) {
    case "payment_confirmed": {
      const [p] = await db
        .select()
        .from(schema.payments)
        .where(and(eq(schema.payments.orderId, orderId), eq(schema.payments.status, "success"), eq(schema.payments.kind, "initial")))
        .orderBy(desc(schema.payments.paidAt))
        .limit(1);
      if (!p) return null;
      return { ...base, template: "payment_confirmed", params: { amount: formatMoney(p.amountMinor), order: label, receiptUrl: receiptUrl(p.reference) } };
    }
    case "qc_ready":
      return { ...base, template: "qc_ready", params: { order: label, photosUrl: appUrl(`/orders/${orderId}`) } };
    case "shipped": {
      const t = (quote.pricingSnapshot as { transitDays?: { min: number; max: number } }).transitDays;
      return { ...base, template: "shipped", params: { order: label, method: quote.shippingMethod === "air" ? "air" : "sea", days: t ? `${t.min}–${t.max}` : "a few" } };
    }
    case "ready_for_pickup": {
      const [p] = order.pickupLocationId ? await db.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, order.pickupLocationId)) : [];
      return { ...base, template: "ready_for_pickup", params: { order: label, place: p ? `${p.name}, ${p.address}, ${p.city}` : "our pickup point" } };
    }
    case "out_for_delivery": {
      const [a] = order.addressId ? await db.select().from(schema.addresses).where(eq(schema.addresses.id, order.addressId)) : [];
      return { ...base, template: "out_for_delivery", params: { order: label, phone: a ? formatPhone(a.phone) : "your number" } };
    }
    case "order_purchased":
    case "order_received":
    case "arrived_ghana":
    case "delivered":
      return { ...base, template, params: { order: label } };
    default:
      return null;
  }
}

export async function balanceDueMessage(orderId: string, amountMinor: number, reason: string): Promise<QueueInput<"balance_due"> | null> {
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!order || amountMinor <= 0) return null;
  return {
    userId: order.userId,
    orderId,
    template: "balance_due",
    params: { order: orderNumberLabel(order.number), amount: formatMoney(amountMinor), reason },
    buttonUrlSuffix: `orders/${orderId}`,
  };
}

export async function refundIssuedMessage(orderId: string, amountMinor: number, toCredit: boolean): Promise<QueueInput<"refund_issued"> | null> {
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!order || amountMinor <= 0) return null;
  return {
    userId: order.userId,
    orderId,
    template: "refund_issued",
    params: { amount: `${formatMoney(amountMinor)}${toCredit ? " as FaBraH credit" : ""}`, order: orderNumberLabel(order.number) },
    buttonUrlSuffix: `orders/${orderId}`,
  };
}
