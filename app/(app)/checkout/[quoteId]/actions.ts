"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAddress } from "@/lib/addresses/service";
import { addressSchema } from "@/lib/addresses/schema";
import { requireUser } from "@/lib/auth/session";
import { devToolsEnabled, env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { CheckoutError, startCheckout, type DeliveryChoice } from "@/lib/orders/service";
import { getPaymentProvider } from "@/lib/payments";
import { orderNumberLabel, paystackEmail } from "@/lib/payments/reference";
import { rateLimit } from "@/lib/rate-limit";

export interface CheckoutState {
  error?: string;
}

const uuid = z.string().uuid();
const choice = z.discriminatedUnion("method", [
  z.object({ method: z.literal("pickup"), pickupLocationId: uuid }),
  z.object({ method: z.literal("delivery"), addressId: z.union([uuid, z.literal("new")]) }),
]);

export async function payForQuote(_prev: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const quoteId = uuid.safeParse(formData.get("quoteId"));
  if (!quoteId.success) return { error: "Something went wrong. Please reload the page." };
  const user = await requireUser(`/checkout/${quoteId.data}`);

  const limit = await rateLimit(`checkout:${user.id}`, 20, 60 * 60);
  if (!limit.ok) return { error: "Too many payment attempts. Please wait a little and try again." };

  const parsed = choice.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Choose a pickup point or a delivery address." };

  // Test payments (PAYSTACK_MODE=mock) only work where the test checkout page exists. On the live
  // site without Paystack keys, say so instead of sending the customer to a missing page.
  if (env().PAYSTACK_MODE === "mock" && !devToolsEnabled()) {
    logger.warn("Checkout tried while PAYSTACK_MODE=mock in production");
    return { error: "Online payment isn't switched on yet. Please message us on WhatsApp to complete this order, or try again later." };
  }

  let delivery: DeliveryChoice;
  if (parsed.data.method === "delivery" && parsed.data.addressId === "new") {
    const addr = addressSchema.safeParse(Object.fromEntries(formData));
    if (!addr.success) return { error: addr.error.issues[0]?.message ?? "Check the address." };
    const created = await createAddress(user.id, addr.data);
    delivery = { method: "delivery", addressId: created.id };
  } else {
    delivery = parsed.data as DeliveryChoice;
  }

  let target: string;
  try {
    const result = await startCheckout(user.id, quoteId.data, delivery, { useCredit: formData.get("useCredit") === "on" });
    if (!result.payment) {
      target = `/orders/${result.orderId}`;
    } else {
      const e = env();
      const { authorizationUrl } = await getPaymentProvider().initialize({
        reference: result.payment.reference,
        amountMinor: result.payment.amountMinor,
        currency: "GHS",
        email: paystackEmail(user, e.APP_EMAIL_DOMAIN),
        callbackUrl: new URL("/checkout/callback", e.APP_URL).toString(),
        metadata: { order_id: result.orderId, order: orderNumberLabel(result.orderNumber) },
      });
      target = authorizationUrl;
    }
  } catch (err) {
    if (err instanceof CheckoutError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "checkout failed");
    return { error: "We couldn't start the payment. Please try again." };
  }
  redirect(target);
}
