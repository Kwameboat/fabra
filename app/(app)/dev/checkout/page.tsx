import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { db, schema } from "@/lib/db";
import { devToolsEnabled, env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { mockPay } from "./actions";

export const metadata = { title: "Mock checkout", robots: { index: false } };
export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ reference?: string }>;
}

/** Dev-only stand-in for Paystack's hosted checkout (PAYSTACK_MODE=mock). */
export default async function MockCheckoutPage({ searchParams }: Props) {
  if (!devToolsEnabled() || env().PAYSTACK_MODE !== "mock") notFound();
  const { reference } = await searchParams;
  if (!reference) notFound();
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference)).limit(1);
  if (!payment) notFound();

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Mock checkout</h1>
      <p className="text-sm text-muted-foreground">Test mode: no money moves. Pick what the customer does on Paystack.</p>
      <Card className="space-y-1">
        <p className="text-sm text-muted-foreground">Reference {payment.reference}</p>
        <p className="text-2xl font-bold tabular-nums">{formatMoney(payment.amountMinor)}</p>
        <p className="text-sm">Status: {payment.status}</p>
      </Card>
      <form action={mockPay} className="grid gap-3">
        <input type="hidden" name="reference" value={payment.reference} />
        <Button type="submit" name="outcome" value="success" size="lg">
          Pay with mobile money (succeeds)
        </Button>
        <Button type="submit" name="outcome" value="failed" size="lg" variant="outline">
          Payment fails
        </Button>
      </form>
    </section>
  );
}
