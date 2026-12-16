import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { verifyLinkSignature } from "@/lib/receipts/link";
import { leadLabel } from "@/lib/shipping/leads";
import { payLeadAction } from "./actions";

export const metadata = { title: "Pay for your shipment", robots: { index: false } };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ sig?: string }>;
}

/** Public pay page for a shipping lead (link sent on WhatsApp, signed; no login needed). */
export default async function LeadPayPage({ params, searchParams }: Props) {
  const reference = decodeURIComponent((await params).reference);
  const { sig } = await searchParams;
  if (!verifyLinkSignature("lead-pay", reference, sig)) notFound();
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference));
  if (!payment || payment.kind !== "lead" || !payment.leadId) notFound();
  const [lead] = await db.select().from(schema.shippingLeads).where(eq(schema.shippingLeads.id, payment.leadId));
  if (!lead) notFound();

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Shipment {leadLabel(lead.id)}</h1>
      <Card className="space-y-2">
        {lead.firmQuoteMinor ? <p>Firm quote: {formatMoney(lead.firmQuoteMinor)}</p> : null}
        <p className="text-xl font-bold">To pay now: {formatMoney(payment.amountMinor)}</p>
        {payment.status === "success" ? (
          <p role="status" data-testid="lead-paid">
            Paid. Thank you! Your shipment is booked and we&apos;ll message you on WhatsApp to arrange the pickup.
          </p>
        ) : payment.status === "pending" ? (
          <form action={payLeadAction}>
            <input type="hidden" name="reference" value={reference} />
            <input type="hidden" name="sig" value={sig} />
            <Button type="submit" size="lg" className="w-full">
              Pay with MoMo or card
            </Button>
          </form>
        ) : (
          <p>This payment link is no longer active. Please ask us on WhatsApp for a new one.</p>
        )}
      </Card>
    </div>
  );
}
