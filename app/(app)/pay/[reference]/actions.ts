"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { getPaymentProvider } from "@/lib/payments";
import { verifyLinkSignature } from "@/lib/receipts/link";
import { leadLabel } from "@/lib/shipping/leads";

export async function payLeadAction(formData: FormData): Promise<void> {
  const reference = String(formData.get("reference") ?? "");
  const sig = String(formData.get("sig") ?? "");
  if (!verifyLinkSignature("lead-pay", reference, sig)) redirect("/ship");
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference));
  if (!payment || payment.kind !== "lead" || payment.status !== "pending" || !payment.leadId) redirect(`/pay/${encodeURIComponent(reference)}?sig=${sig}`);
  const [lead] = await db.select().from(schema.shippingLeads).where(eq(schema.shippingLeads.id, payment.leadId));
  const e = env();
  const { authorizationUrl } = await getPaymentProvider().initialize({
    reference,
    amountMinor: payment.amountMinor,
    currency: "GHS",
    email: `${lead!.whatsappPhone.replace(/\D/g, "")}@noemail.${e.APP_EMAIL_DOMAIN}`,
    callbackUrl: new URL("/checkout/callback", e.APP_URL).toString(),
    metadata: { lead_id: payment.leadId, lead: leadLabel(payment.leadId) },
  });
  redirect(authorizationUrl);
}
