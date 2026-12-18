import { eq } from "drizzle-orm";
import { Clock, Info } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExpiryCountdown } from "@/components/quote/expiry-countdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/session";
import type { Product, Variant } from "@/lib/catalog/types";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import type { QuoteLine } from "@/lib/pricing/types";
import { isQuoteExpired } from "@/lib/quotes/time";
import { productImageSrc } from "@/lib/catalog/image-url";

export const metadata = { title: "Your quote", robots: { index: false } };

interface Props {
  params: Promise<{ id: string }>;
}

export default async function QuotePage({ params }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [quote] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, id)).limit(1);
  if (!quote) notFound();
  const user = await getCurrentUser();
  // Quotes made while signed in are private to that user; anonymous quotes are viewable by link.
  if (quote.userId && quote.userId !== user?.id) notFound();

  const items = await db.select().from(schema.quoteItems).where(eq(schema.quoteItems.quoteId, id));
  const lines = quote.lineItems as QuoteLine[];
  const snapshot = quote.pricingSnapshot as { transitDays?: { min: number; max: number } };
  const expired = isQuoteExpired(quote);

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Your all-in price</h1>

      <Card className="space-y-3">
        {items.map((it) => {
          const p = it.productSnapshot as Product & { selectedVariant: Variant };
          return (
            <div key={it.id} className="flex gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={productImageSrc(p.images[0])} alt="" className="size-16 shrink-0 rounded-xl bg-secondary object-cover" />
              <div className="min-w-0 text-sm">
                <p className="line-clamp-2 font-medium">{p.titleEn}</p>
                <p className="text-muted-foreground">
                  {Object.values(p.selectedVariant.attributes).join(" · ")} · Qty {it.quantity}
                </p>
              </div>
            </div>
          );
        })}
      </Card>

      <Card>
        <dl className="divide-y">
          {lines.map((l) => (
            <div key={l.code} className="flex items-start justify-between gap-4 py-2">
              <dt>
                <span className="font-medium">{l.label}</span>
                {l.estimated ? <span className="ml-1 rounded bg-secondary px-1.5 text-xs">estimate</span> : null}
                {l.note ? <span className="block text-xs text-muted-foreground">{l.note}</span> : null}
              </dt>
              <dd className="shrink-0 tabular-nums">{formatMoney(l.amountMinor)}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between py-3 text-lg font-bold">
            <dt>Total to pay</dt>
            <dd className="tabular-nums" data-testid="quote-total">
              {formatMoney(quote.totalMinor)}
            </dd>
          </div>
        </dl>
      </Card>

      <p className="flex items-center gap-2 text-sm">
        <Clock className="size-4" aria-hidden />
        <ExpiryCountdown expiresAt={quote.expiresAt.toISOString()} />
        <span className="text-muted-foreground">(until {quote.expiresAt.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" })})</span>
      </p>
      {snapshot.transitDays ? (
        <p className="text-sm text-muted-foreground">
          Arrives in Ghana about {snapshot.transitDays.min}–{snapshot.transitDays.max} days after we buy it.
        </p>
      ) : null}
      {quote.weightEstimated ? (
        <Card className="flex gap-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>The seller didn&apos;t list a weight, so freight is estimated. We weigh your parcel at our China warehouse; if it&apos;s heavier, we&apos;ll ask you for the difference before it ships.</p>
        </Card>
      ) : null}

      {expired ? (
        <Button disabled className="w-full" size="lg">
          Quote expired
        </Button>
      ) : (
        <Link href={`/checkout/${quote.id}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
          Pay with MoMo or card
        </Link>
      )}
      {!user ? (
        <p className="text-center text-sm">
          <Link href={`/login?next=/quotes/${quote.id}`} className="underline">
            Sign in
          </Link>{" "}
          to pay. Your quote comes with you.
        </p>
      ) : null}
    </section>
  );
}
