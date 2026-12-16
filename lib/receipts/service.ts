import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import type { QuoteLine } from "@/lib/pricing/types";
import type { ReceiptData } from "./pdf";

/** Receipt contents for a successful payment, with the owning user id for access checks. */
export async function loadReceipt(reference: string): Promise<{ data: ReceiptData; userId: string } | null> {
  const [row] = await db
    .select({ payment: schema.payments, order: schema.orders, quote: schema.quotes, user: schema.users })
    .from(schema.payments)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.payments.orderId))
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId))
    .where(eq(schema.payments.reference, reference));
  if (!row || row.payment.status !== "success") return null;
  const { payment, order, quote, user } = row;

  let delivery = "Pickup";
  if (order.pickupLocationId) {
    const [p] = await db.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, order.pickupLocationId));
    if (p) delivery = `Pickup: ${p.name}, ${p.city}`;
  } else if (order.addressId) {
    const [a] = await db.select().from(schema.addresses).where(eq(schema.addresses.id, order.addressId));
    delivery = a ? `Delivery: ${a.area ?? ""} ${a.city}, ${a.region}`.replace(/\s+/g, " ") : "Delivery";
  }

  let lines: ReceiptData["lines"];
  if (payment.kind === "initial") {
    lines = (quote.lineItems as QuoteLine[]).map((l) => ({ label: l.estimated ? `${l.label} (estimate)` : l.label, amountMinor: l.amountMinor }));
    if (order.deliveryFeeMinor) lines.push({ label: "Delivery in Ghana", amountMinor: order.deliveryFeeMinor });
    const sum = lines.reduce((s, l) => s + l.amountMinor, 0);
    // Older attempts can differ from the current total (e.g. delivery choice changed): show what was paid.
    if (sum !== payment.amountMinor) lines.push({ label: "Adjustment", amountMinor: payment.amountMinor - sum });
  } else {
    lines = [{ label: payment.kind === "balance" ? "Outstanding balance" : "Payment", amountMinor: payment.amountMinor }];
  }

  return {
    userId: user.id,
    data: {
      orderNumber: orderNumberLabel(order.number),
      reference: payment.reference,
      kind: payment.kind,
      paidAt: payment.paidAt ?? payment.updatedAt,
      channel: payment.channel,
      customer: { name: user.name, phone: formatPhone(user.phone) },
      lines,
      totalMinor: payment.amountMinor,
      delivery,
    },
  };
}
