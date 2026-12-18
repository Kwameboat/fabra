import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderTimeline } from "@/components/order/timeline";
import { StatusBadge } from "@/components/order/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { getOrderForUser } from "@/lib/orders/queries";
import { orderNumberLabel } from "@/lib/payments/reference";
import { PayBalanceButton } from "./pay-balance";
import { productImageSrc } from "@/lib/catalog/image-url";

export const metadata = { title: "Order", robots: { index: false } };
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string }>;
}

const ITEM_STATUS: Record<string, string> = {
  pending: "Waiting to buy",
  purchased: "Bought",
  out_of_stock: "Out of stock",
  substitute_offered: "Alternative offered",
  substituted: "Replaced with an alternative",
  refunded: "Refunded",
};

export default async function OrderPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requireUser(`/orders/${id}`);
  const data = await getOrderForUser(user.id, id);
  if (!data) notFound();
  const { order, items, events, payments, pickup, address, qcPhotos, refunds } = data;
  const justPaid = (await searchParams).paid === "1" && order.status === "PAID";

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Order {orderNumberLabel(order.number)}</h1>
        <StatusBadge status={order.status} />
      </div>

      {justPaid ? (
        <Card className="flex gap-3 border-green-300 bg-green-50">
          <CheckCircle2 className="size-6 shrink-0 text-green-700" aria-hidden />
          <p>Payment received, thank you! We&apos;ll buy your items from the seller and keep you posted on WhatsApp.</p>
        </Card>
      ) : null}

      {order.status === "AWAITING_PAYMENT" ? (
        <Card className="space-y-3">
          <p>This order is waiting for payment.</p>
          <Link href={`/checkout/${order.quoteId}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
            Pay {formatMoney(order.totalMinor)}
          </Link>
        </Card>
      ) : null}

      {order.balanceDueMinor > 0 ? (
        <Card className="border-amber-300 bg-amber-50">
          <p className="font-medium">Balance due: {formatMoney(order.balanceDueMinor)}</p>
          <p className="mb-3 text-sm">Your order is handed over once the balance is paid.</p>
          {!["REFUND_PENDING", "REFUNDED", "CANCELLED"].includes(order.status) ? <PayBalanceButton orderId={order.id} label={`Pay balance ${formatMoney(order.balanceDueMinor)}`} /> : null}
        </Card>
      ) : null}

      <Card className="space-y-3">
        <CardTitle>Items</CardTitle>
        {items.map((it) => (
          <div key={it.id} className="flex gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={productImageSrc(it.product.images[0])} alt="" className="size-14 shrink-0 rounded-xl bg-secondary object-cover" />
            <div className="min-w-0 text-sm">
              <p className="line-clamp-2 font-medium">{it.product.titleEn}</p>
              <p className="text-muted-foreground">
                {Object.values(it.product.selectedVariant.attributes).join(" · ")} · Qty {it.quantity}
              </p>
              <p className="text-xs">{ITEM_STATUS[it.status] ?? it.status}</p>
            </div>
          </div>
        ))}
      </Card>

      {qcPhotos.length ? (
        <Card className="space-y-3">
          <CardTitle>Quality check photos</CardTitle>
          <p className="text-sm text-muted-foreground">Taken at our China warehouse before shipping.</p>
          <div className="grid grid-cols-3 gap-2">
            {qcPhotos.map((p) => (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="Quality check photo of your item" className="aspect-square w-full rounded object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="space-y-3">
        <CardTitle>Progress</CardTitle>
        <OrderTimeline status={order.status} deliveryMethod={order.deliveryMethod} events={events} />
      </Card>

      <Card className="space-y-2 text-sm">
        <CardTitle>{order.deliveryMethod === "pickup" ? "Pickup" : "Delivery"}</CardTitle>
        {pickup ? (
          <p>
            {pickup.name}, {pickup.address}, {pickup.city}
            {pickup.hours ? ` · ${pickup.hours}` : ""}
          </p>
        ) : null}
        {address ? <p>{[address.area, address.city, address.region, address.gpsCode].filter(Boolean).join(", ")}</p> : null}
      </Card>

      <Card className="space-y-1 text-sm">
        <CardTitle>Payment</CardTitle>
        <div className="flex justify-between">
          <span>Quote</span>
          <span className="tabular-nums">{formatMoney(order.totalMinor - order.deliveryFeeMinor)}</span>
        </div>
        {order.deliveryFeeMinor > 0 ? (
          <div className="flex justify-between">
            <span>Delivery</span>
            <span className="tabular-nums">{formatMoney(order.deliveryFeeMinor)}</span>
          </div>
        ) : null}
        <div className="flex justify-between font-bold">
          <span>Total</span>
          <span className="tabular-nums">{formatMoney(order.totalMinor)}</span>
        </div>
        {payments
          .filter((p) => p.status === "success")
          .map((p) => (
            <p key={p.id} className="text-muted-foreground">
              Paid {formatMoney(p.amountMinor)} by {p.channel === "mobile_money" ? "mobile money" : (p.channel ?? "Paystack")} · ref {p.reference} ·{" "}
              <a href={`/receipts/${encodeURIComponent(p.reference)}`} className="underline" target="_blank" rel="noopener">
                Receipt (PDF)
              </a>
            </p>
          ))}
        {refunds
          .filter((r) => r.status !== "failed")
          .map((r) => (
            <p key={r.id} className="text-muted-foreground" data-testid="refund-line">
              Refund {formatMoney(r.amountMinor)} {r.toCredit ? "as FaBraH credit" : "to your MoMo or card"} · {r.status === "processed" ? "done" : "in progress"}
            </p>
          ))}
        <Link href={`/quotes/${order.quoteId}`} className="underline">
          Price breakdown
        </Link>
      </Card>
    </section>
  );
}
