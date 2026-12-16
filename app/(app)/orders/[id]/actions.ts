"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { startBalancePayment } from "@/lib/orders/balance";
import { CheckoutError } from "@/lib/orders/service";
import { getPaymentProvider } from "@/lib/payments";
import { orderNumberLabel, paystackEmail } from "@/lib/payments/reference";
import { rateLimit } from "@/lib/rate-limit";

export interface BalanceState {
  error?: string;
}

export async function payBalance(_prev: BalanceState, formData: FormData): Promise<BalanceState> {
  const orderId = z.string().uuid().safeParse(formData.get("orderId"));
  if (!orderId.success) return { error: "Something went wrong. Please reload the page." };
  const user = await requireUser(`/orders/${orderId.data}`);
  if (!(await rateLimit(`checkout:${user.id}`, 20, 60 * 60)).ok) return { error: "Too many payment attempts. Please wait a little and try again." };
  let target: string;
  try {
    const p = await startBalancePayment(user.id, orderId.data);
    const e = env();
    const { authorizationUrl } = await getPaymentProvider().initialize({
      reference: p.reference,
      amountMinor: p.amountMinor,
      currency: "GHS",
      email: paystackEmail(user, e.APP_EMAIL_DOMAIN),
      callbackUrl: new URL("/checkout/callback", e.APP_URL).toString(),
      metadata: { order_id: orderId.data, order: orderNumberLabel(p.orderNumber), kind: "balance" },
    });
    target = authorizationUrl;
  } catch (err) {
    if (err instanceof CheckoutError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "balance payment failed to start");
    return { error: "We couldn't start the payment. Please try again." };
  }
  redirect(target);
}
