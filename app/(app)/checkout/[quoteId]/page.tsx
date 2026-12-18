import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { listAddresses } from "@/lib/addresses/service";
import { requireUser } from "@/lib/auth/session";
import { loadPricingConfig } from "@/lib/config/pricing";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { isQuoteExpired } from "@/lib/quotes/time";
import { CheckoutForm } from "./checkout-form";
import { creditBalance } from "@/lib/credits/service";

export const metadata = { title: "Checkout", robots: { index: false } };

interface Props {
  params: Promise<{ quoteId: string }>;
}

export default async function CheckoutPage({ params }: Props) {
  const { quoteId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(quoteId)) notFound();
  const user = await requireUser(`/checkout/${quoteId}`);
  const [quote] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, quoteId)).limit(1);
  if (!quote || (quote.userId && quote.userId !== user.id)) notFound();

  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.quoteId, quoteId)).limit(1);
  if (order && order.status !== "AWAITING_PAYMENT") redirect(`/orders/${order.id}`);

  if (quote.status !== "active" || isQuoteExpired(quote)) {
    return (
      <section className="space-y-4">
        <h1 className="text-3xl font-bold">This quote has expired</h1>
        <p>Prices and exchange rates change, so quotes last a short time. Paste the link again for a fresh price.</p>
        <Link href="/" className="underline">
          Get a new quote
        </Link>
      </section>
    );
  }

  const [config, addresses, pickups, itemCount, creditMinor] = await Promise.all([
    loadPricingConfig(),
    listAddresses(user.id),
    db.select().from(schema.pickupLocations).where(and(eq(schema.pickupLocations.active, true))),
    db.$count(schema.quoteItems, eq(schema.quoteItems.quoteId, quoteId)),
    creditBalance(user.id),
  ]);

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Checkout</h1>
      <Card className="flex items-center justify-between">
        <div>
          <p className="font-medium">
            {itemCount} item{itemCount === 1 ? "" : "s"} · {quote.shippingMethod === "air" ? "Air" : "Sea"} freight
          </p>
          <Link href={`/quotes/${quote.id}`} className="text-sm underline">
            See price breakdown
          </Link>
        </div>
        <p className="text-lg font-bold tabular-nums">{formatMoney(quote.totalMinor)}</p>
      </Card>
      <CheckoutForm
        quoteId={quote.id}
        quoteTotalMinor={quote.totalMinor}
        feeConfig={{
          delivery_fee_minor_by_region: config.delivery_fee_minor_by_region,
          payment_fee_bps: config.payment_fee_bps,
          payment_fee_mode: config.payment_fee_mode,
          round_total_to_minor: config.round_total_to_minor,
        }}
        pickups={pickups.map((p) => ({ id: p.id, name: p.name, detail: `${p.address}, ${p.city}${p.hours ? ` · ${p.hours}` : ""}` }))}
        addresses={addresses.map((a) => ({ id: a.id, region: a.region, text: [a.label, a.area, a.city, a.region].filter(Boolean).join(", "), isDefault: a.isDefault }))}
        defaultPhone={formatPhone(user.phone)}
        creditMinor={Math.max(0, creditMinor)}
      />
    </section>
  );
}
