import "server-only";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { runTx } from "@/lib/db/tx";
import { paymentReference } from "@/lib/payments/reference";
import { TERMINAL, type OrderStatus } from "./state-machine";
import { CheckoutError } from "./service";

/** Opens a Paystack payment for an order's outstanding balance (extra freight/duty, price rise). */
export async function startBalancePayment(userId: string, orderId: string): Promise<{ reference: string; amountMinor: number; orderNumber: number }> {
  return runTx(async (tx) => {
    const [order] = await tx
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId)))
      .for("update");
    if (!order) throw new CheckoutError("We couldn't find that order.", "NOT_FOUND");
    if (order.balanceDueMinor <= 0) throw new CheckoutError("There's nothing to pay on this order.", "QUOTE_CLOSED");
    if (TERMINAL.includes(order.status as OrderStatus) || order.status === "REFUND_PENDING") throw new CheckoutError("This order can't take payments now. Please contact us.", "QUOTE_CLOSED");
    const reference = paymentReference(order.number);
    await tx.insert(schema.payments).values({ orderId, kind: "balance", reference, amountMinor: order.balanceDueMinor, currency: order.currency });
    return { reference, amountMinor: order.balanceDueMinor, orderNumber: order.number };
  });
}
