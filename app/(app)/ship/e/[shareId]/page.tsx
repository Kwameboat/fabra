import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LeadForm } from "@/components/ship/lead-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { countryName } from "@/lib/shipping/countries";
import { getEstimate, METHOD_LABELS, methodSummary, routeLabel } from "@/lib/shipping/service";

interface Props {
  params: Promise<{ shareId: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const est = await getEstimate((await params).shareId);
  return { title: est ? `Shipping estimate: ${routeLabel(est.inputs)}` : "Shipping estimate", robots: { index: false } };
}

const usd = (minor: number) => `US$${Math.round(minor / 100).toLocaleString("en-US")}`;

const CARGO_LABEL: Record<string, string> = {
  general: "General goods",
  batteries: "Electronics with batteries",
  liquids: "Liquids or cosmetics",
  food: "Food items",
  documents: "Documents",
  fragile: "Fragile",
  high_value: "High value",
};

export default async function EstimatePage({ params }: Props) {
  const est = await getEstimate((await params).shareId);
  if (!est) notFound();
  const { inputs, result } = est;
  const route = routeLabel(inputs);
  const shareUrl = new URL(`/ship/e/${est.shareId}`, env().APP_URL).toString();
  const shareText = [`Shipping ${route} (estimate):`, ...result.methods.slice(0, 3).map((m) => methodSummary(m, formatMoney)), shareUrl].join("\n");
  const validTo = result.methods.map((m) => m.validTo).filter((d): d is string => !!d).sort()[0];
  const placeholder = result.methods.some((m) => m.isPlaceholder);

  return (
    <div className="space-y-5">
      <section className="space-y-1">
        <p className="text-sm text-muted-foreground">Shipping estimate</p>
        <h1 className="text-2xl font-bold leading-tight">{route}</h1>
        <p className="text-sm text-muted-foreground">
          {inputs.packages.reduce((s, p) => s + p.quantity, 0)} item(s) · {result.actualKg} kg · {result.totalCbm} m³ · {CARGO_LABEL[inputs.cargoType] ?? inputs.cargoType}
          {inputs.destination.country === "GH" ? ` · ${inputs.destination.delivery === "door" ? "door delivery" : "pickup point"}` : ""}
        </p>
      </section>

      <p className="rounded-xl border border-ink/20 bg-secondary p-3 text-sm" data-testid="estimate-disclaimer">
        Estimate only. The final price depends on the actual measured weight and size of your goods.
        {validTo ? ` Rates valid until ${validTo}.` : ""}
        {placeholder ? " These are sample rates while we finalise our forwarder prices." : ""}
      </p>

      {result.noRates ? (
        <Card className="space-y-2">
          <CardTitle>We don&apos;t have an instant price for this route yet</CardTitle>
          <p className="text-sm">
            Tell us about your shipment from {countryName(inputs.origin.country)} and we&apos;ll get you a price from our partners on WhatsApp.
          </p>
        </Card>
      ) : (
        <ul className="space-y-3" aria-label="Shipping options">
          {result.methods.map((m) => (
            <li key={m.method}>
              <Card className="space-y-2" data-testid="method-card">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold">{METHOD_LABELS[m.method]}</h2>
                  {m.tags.map((t) => (
                    <span key={t} className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground" data-testid={`tag-${t}`}>
                      {t === "cheapest" ? "Cheapest" : "Fastest"}
                    </span>
                  ))}
                </div>
                <p className="text-2xl font-bold" data-testid="price-range">
                  {formatMoney(m.lowMinor)} – {formatMoney(m.highMinor)}
                </p>
                <p className="text-sm text-muted-foreground">
                  About {usd(m.usd.lowMinor)} – {usd(m.usd.highMinor)} · {m.transitDaysMin}–{m.transitDaysMax} days
                </p>
                <details>
                  <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">See the breakdown</summary>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                    <dt>
                      Freight ({m.chargeable.value} {m.chargeable.unit === "kg" ? "kg charged" : m.chargeable.unit === "cbm" ? "freight units (m³ or tonnes)" : m.chargeable.unit === "shipment" ? "live carrier quote" : "container"})
                      {m.minChargeApplied ? ", minimum charge" : ""}
                    </dt>
                    <dd>{formatMoney(m.breakdown.freightMinor)}</dd>
                    {m.breakdown.surchargeMinor ? (
                      <>
                        <dt>Fuel and special-goods surcharges</dt>
                        <dd>{formatMoney(m.breakdown.surchargeMinor)}</dd>
                      </>
                    ) : null}
                    {m.breakdown.feesMinor ? (
                      <>
                        <dt>Pickup and handling fees</dt>
                        <dd>{formatMoney(m.breakdown.feesMinor)}</dd>
                      </>
                    ) : null}
                    {m.breakdown.insuranceMinor ? (
                      <>
                        <dt>Insurance</dt>
                        <dd>{formatMoney(m.breakdown.insuranceMinor)}</dd>
                      </>
                    ) : null}
                    {m.breakdown.dutyMinor ? (
                      <>
                        <dt>Duties and taxes (estimate)</dt>
                        <dd>{formatMoney(m.breakdown.dutyMinor)}</dd>
                      </>
                    ) : null}
                    {m.breakdown.localDeliveryMinor ? (
                      <>
                        <dt>Delivery to your door</dt>
                        <dd>{formatMoney(m.breakdown.localDeliveryMinor)}</dd>
                      </>
                    ) : null}
                    <dt className="font-semibold">Middle of the range</dt>
                    <dd className="font-semibold">{formatMoney(m.totalMinor)}</dd>
                  </dl>
                </details>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1 text-sm text-muted-foreground">
        {result.suggestFcl ? <p>That&apos;s a lot of volume: a full container may cost less. Ask us for a container quote.</p> : null}
        {result.duty === "included" ? (
          <p>Duties and taxes are an estimate on the value you gave plus freight{result.dutyVerified ? "" : ", using rates we're still confirming with a licensed customs broker"}.</p>
        ) : result.duty === "needs_value" ? (
          <p>Duties and taxes are not included. Add the value of your goods for an estimate.</p>
        ) : (
          <p>Duties and taxes are not included for this destination.</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <a href="#firm-quote" className={buttonVariants({ size: "lg" })}>
          Get a firm quote
        </a>
        <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Share on WhatsApp
        </a>
      </div>

      <Card id="firm-quote" className="space-y-3">
        <CardTitle>Get a firm quote</CardTitle>
        <p className="text-sm text-muted-foreground">We&apos;ll check the details, confirm the price on WhatsApp and send you a MoMo or card payment link to book.</p>
        <LeadForm shareId={est.shareId} />
      </Card>

      <Link href="/ship" className="block text-center underline">
        Start a new estimate
      </Link>
    </div>
  );
}
