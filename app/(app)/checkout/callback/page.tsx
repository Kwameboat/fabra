import { eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { confirmPayment } from "@/lib/orders/service";
import { getPaymentProvider } from "@/lib/payments";
import { leadPayPath } from "@/lib/shipping/leads";

export const metadata = { title: "Payment", robots: { index: false } };
export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ reference?: string; trxref?: string }>;
}

/**
 * Paystack sends the customer back here. We never trust the redirect: the transaction is verified
 * server-side (the webhook may already have done it; confirmPayment is idempotent).
 */
export default async function PaymentCallbackPage({ searchParams }: Props) {
  const sp = await searchParams;
  const reference = sp.reference ?? sp.trxref;
  if (!reference) redirect("/orders");

  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference)).limit(1);
  // Shipping-lead payments need no login: verify, then back to their signed pay page.
  if (payment?.kind === "lead") {
    if (payment.status === "pending") {
      try {
        await confirmPayment(await getPaymentProvider().verify(reference), { type: "system" });
      } catch (err) {
        logger.error({ reference, err: (err as Error).message }, "lead callback verify failed");
      }
    }
    redirect(`/${leadPayPath(reference)}`);
  }
  const user = await requireUser("/orders");
  const [order] = payment?.orderId ? await db.select().from(schema.orders).where(eq(schema.orders.id, payment.orderId)).limit(1) : [];
  if (!payment || !order || order.userId !== user.id) redirect("/orders");

  let outcome = payment.status === "success" ? "already" : "pending";
  if (payment.status === "pending") {
    try {
      const verified = await getPaymentProvider().verify(reference);
      outcome = (await confirmPayment(verified, { type: "customer", id: user.id })).outcome;
    } catch (err) {
      logger.error({ reference, err: (err as Error).message }, "callback verify failed");
    }
  } else if (payment.status !== "success") {
    outcome = "failed";
  }

  if (outcome === "paid" || outcome === "already" || outcome === "duplicate") redirect(`/orders/${order.id}${payment.kind === "initial" ? "?paid=1" : ""}`);

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">{outcome === "pending" ? "Waiting for your payment" : "Payment not completed"}</h1>
      <p>
        {outcome === "pending"
          ? "If you approved the MoMo prompt, it can take a minute. We'll update your order as soon as Paystack confirms it."
          : "No money was taken. You can try again, or use a different number or card."}
      </p>
      <div className="flex gap-4">
        <Link href={payment.kind === "balance" ? `/orders/${order.id}` : `/checkout/${order.quoteId}`} className="font-medium underline">
          Try again
        </Link>
        <Link href={`/orders/${order.id}`} className="underline">
          View order
        </Link>
      </div>
    </section>
  );
}
