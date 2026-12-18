import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { StatusBadge } from "@/components/order/status-badge";
import { Card, CardTitle } from "@/components/ui/card";
import { getAdminOrder } from "@/lib/admin/orders";
import { formatMoney } from "@/lib/money";
import { nextStatuses, STATUS_LABELS } from "@/lib/orders/state-machine";
import { PARTNER_LABELS, PARTNERS } from "@/lib/partners";
import { formatPhone } from "@/lib/phone";
import { balanceAction, refundAction, itemStatusAction, noteAction, orderStatusAction, partnerAction, purchaseAction, qcPhotoAction } from "../../actions";
import { productImageSrc } from "@/lib/catalog/image-url";

export const metadata = { title: "Order" };

const ITEM_STATUSES = ["pending", "purchased", "out_of_stock", "substitute_offered", "substituted", "refunded"] as const;
const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" });
const yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`;

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await getAdminOrder(id);
  if (!data) notFound();
  const { order, customer, quote, items, events, payments, photos, shipment, address, pickup, lines, label, notifications, refunds, refundable } = data;
  const next = nextStatuses(order.status, { previousStatus: order.previousStatus, balanceDueMinor: order.balanceDueMinor });
  const spentFen = items.flatMap((i) => i.purchases).reduce((s, p) => s + p.actualCostMinor, 0);
  const quotedFen = items.reduce((s, i) => s + i.quoteItem.lineTotalMinor, 0);

  return (
    <section className="space-y-4">
      <PageTitle aside={<StatusBadge status={order.status} />}>Order {label}</PageTitle>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card className="space-y-3">
            <CardTitle>Items</CardTitle>
            {items.map((it) => (
              <div key={it.id} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0" data-testid="admin-item">
                <div className="flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={productImageSrc(it.product.images[0])} alt="" className="size-16 shrink-0 rounded bg-secondary object-cover" />
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{it.product.titleEn}</p>
                    <p className="text-muted-foreground">
                      {it.product.platformLabel ?? it.quoteItem.platform} · {Object.entries(it.product.selectedVariant.attributes).map(([k, v]) => `${k}: ${v}`).join(", ")} · SKU {it.quoteItem.skuId}
                    </p>
                    <p>
                      Qty <strong>{it.quoteItem.quantity}</strong> × {yuan(it.quoteItem.unitPriceMinor)} = {yuan(it.quoteItem.lineTotalMinor)} · seller {it.product.sellerName}
                    </p>
                    {it.product.sourceUrl ? (
                      <a href={it.product.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium underline">
                        Open on {it.product.platformLabel ?? "the marketplace"} <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : null}
                    <p className="mt-1">
                      Buy status: <strong data-testid="item-status">{it.status.replace(/_/g, " ")}</strong>
                      {it.note ? ` · ${it.note}` : ""}
                    </p>
                    {it.purchases.map((p) => (
                      <p key={p.id} className="text-muted-foreground">
                        Paid {yuan(p.actualCostMinor)}
                        {p.sellerOrderNo ? ` · seller order ${p.sellerOrderNo}` : ""} · {when(p.purchasedAt)}
                      </p>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-4">
                  <ActionForm action={purchaseAction} submit="Record purchase" inline>
                    <input type="hidden" name="itemId" value={it.id} />
                    <label className="grid gap-1 text-xs">
                      Paid to seller (¥)
                      <input name="cost" inputMode="decimal" required className={`${field} w-28`} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      Seller order no.
                      <input name="sellerOrderNo" className={`${field} w-36`} />
                    </label>
                  </ActionForm>
                  <ActionForm action={itemStatusAction} submit="Set" inline variant="outline">
                    <input type="hidden" name="itemId" value={it.id} />
                    <label className="grid gap-1 text-xs">
                      Item status
                      <select name="status" defaultValue={it.status} className={field}>
                        {ITEM_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs">
                      Note
                      <input name="note" className={`${field} w-40`} />
                    </label>
                  </ActionForm>
                </div>
              </div>
            ))}
            <p className="border-t pt-2 text-sm">
              Quoted goods {yuan(quotedFen)} · actually paid {yuan(spentFen)}
              {spentFen > 0 ? <span className={spentFen > quotedFen ? " text-destructive" : " text-green-700"}> ({spentFen > quotedFen ? "+" : ""}{yuan(spentFen - quotedFen)})</span> : null}
            </p>
          </Card>

          <Card className="space-y-3">
            <CardTitle>QC photos</CardTitle>
            {photos.length === 0 ? <p className="text-sm text-muted-foreground">No photos yet.</p> : null}
            <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
              {photos.map((p) => (
                <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="QC photo" className="aspect-square w-full rounded object-cover" data-testid="qc-photo" />
                </a>
              ))}
            </div>
            <ActionForm action={qcPhotoAction} submit="Upload" inline>
              <input type="hidden" name="orderId" value={order.id} />
              <label className="grid gap-1 text-xs">
                Photos (JPEG, PNG, WebP, HEIC · 8 MB max)
                <input type="file" name="photos" accept="image/*" multiple required className="text-sm" />
              </label>
              <label className="grid gap-1 text-xs">
                For item
                <select name="itemId" className={field} defaultValue="">
                  <option value="">Whole order</option>
                  {items.map((it, i) => (
                    <option key={it.id} value={it.id}>
                      {i + 1}. {it.product.titleEn.slice(0, 40)}
                    </option>
                  ))}
                </select>
              </label>
            </ActionForm>
          </Card>

          <Card className="space-y-3">
            <CardTitle>History and notes</CardTitle>
            <ActionForm action={noteAction} submit="Add note" inline>
              <input type="hidden" name="orderId" value={order.id} />
              <input name="note" required aria-label="Note" placeholder="Internal note (customers don't see notes)" className={`${field} min-w-64 flex-1`} />
            </ActionForm>
            <ol className="space-y-2 text-sm">
              {events.map((e) => (
                <li key={e.id} className="border-l-2 pl-3">
                  <p>
                    {e.fromStatus !== e.toStatus ? (
                      <strong>
                        {e.fromStatus ? `${STATUS_LABELS[e.fromStatus]} → ` : ""}
                        {STATUS_LABELS[e.toStatus]}
                      </strong>
                    ) : null}{" "}
                    {e.note}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {when(e.createdAt)} · {e.actorType}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3">
            <CardTitle>Status</CardTitle>
            {next.length ? (
              <ActionForm action={orderStatusAction} submit="Change status">
                <input type="hidden" name="orderId" value={order.id} />
                <select name="to" className={`${field} w-full`} aria-label="New status">
                  {next.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
                <input name="note" placeholder="Note (optional)" aria-label="Status note" className={`${field} w-full`} />
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">No further status changes.</p>
            )}
            {order.balanceDueMinor > 0 ? <p className="rounded bg-amber-50 p-2 text-sm">Balance due {formatMoney(order.balanceDueMinor)}: pickup and delivery are blocked until it&apos;s paid.</p> : null}
          </Card>

          <Card className="space-y-2 text-sm">
            <CardTitle>Customer</CardTitle>
            <p>
              <Link href={`/admin/customers/${customer.id}`} className="font-medium underline">
                {formatPhone(customer.phone)}
              </Link>
              {customer.name ? ` · ${customer.name}` : ""}
            </p>
            <p>WhatsApp updates {customer.whatsappOptIn ? "on" : "off"}</p>
            <p className="font-medium">{order.deliveryMethod === "pickup" ? "Pickup" : "Delivery"}</p>
            {pickup ? <p>{pickup.name}, {pickup.city}</p> : null}
            {address ? (
              <p>
                {[address.area, address.landmark, address.city, address.region, address.gpsCode].filter(Boolean).join(", ")} · {formatPhone(address.phone)}
              </p>
            ) : null}
          </Card>

          <Card className="space-y-2 text-sm">
            <CardTitle>Money</CardTitle>
            <dl className="space-y-1">
              {lines.map((l) => (
                <div key={l.code} className="flex justify-between gap-2">
                  <dt>{l.label}</dt>
                  <dd className="tabular-nums">{formatMoney(l.amountMinor)}</dd>
                </div>
              ))}
              {order.deliveryFeeMinor > 0 ? (
                <div className="flex justify-between gap-2">
                  <dt>Delivery</dt>
                  <dd className="tabular-nums">{formatMoney(order.deliveryFeeMinor)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-2 font-bold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatMoney(order.totalMinor)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              {quote.shippingMethod} freight · rates {Object.entries(quote.fxRates as Record<string, unknown>).map(([k, v]) => `${k} ${v}`).join(", ")}
            </p>
            {payments.map((p) => (
              <p key={p.id}>
                {p.kind} {formatMoney(p.amountMinor)} · <strong>{p.status}</strong> · {p.reference}
                {p.status === "success" ? (
                  <>
                    {" "}
                    ·{" "}
                    <a href={`/receipts/${encodeURIComponent(p.reference)}`} className="underline" target="_blank" rel="noopener">
                      receipt
                    </a>
                  </>
                ) : null}
              </p>
            ))}
            <ActionForm action={balanceAction} submit="Set balance due" variant="outline">
              <input type="hidden" name="orderId" value={order.id} />
              <input name="amount" inputMode="decimal" placeholder="Amount in GH₵ (0 to clear)" aria-label="Balance amount" className={`${field} w-full`} />
              <input name="reason" placeholder="Reason, e.g. seller raised the price" aria-label="Balance reason" className={`${field} w-full`} />
            </ActionForm>
          </Card>

          <Card className="space-y-2 text-sm">
            <CardTitle>Refunds</CardTitle>
            {refunds.length === 0 ? <p className="text-muted-foreground">No refunds.</p> : null}
            {refunds.map((r) => {
              const raw = (r.raw ?? {}) as { outcome?: string; method?: string; error?: string };
              return (
                <p key={r.id} data-testid="admin-refund">
                  {formatMoney(r.amountMinor)} · {raw.method === "credit" ? "store credit" : "to MoMo/card"} · <strong>{r.status}</strong> · {r.reason}
                  {raw.error ? <span className="block text-xs text-destructive">{raw.error}</span> : null}
                </p>
              );
            })}
            {refundable.some((r) => r.maxMinor > 0) ? (
              <ActionForm action={refundAction} submit="Issue refund" variant="destructive">
                <input type="hidden" name="orderId" value={order.id} />
                <select name="paymentId" aria-label="Payment to refund" className={`${field} w-full`}>
                  {refundable
                    .filter((r) => r.maxMinor > 0)
                    .map((r) => (
                      <option key={r.payment.id} value={r.payment.id}>
                        {r.payment.reference} · up to {formatMoney(r.maxMinor)}
                        {r.maxToOriginalMinor < r.maxMinor ? ` (${formatMoney(r.maxToOriginalMinor)} to card/MoMo)` : ""}
                      </option>
                    ))}
                </select>
                <input name="amount" inputMode="decimal" placeholder="Amount in GH₵" aria-label="Refund amount" className={`${field} w-full`} />
                <input name="reason" placeholder="Reason, e.g. out of stock" aria-label="Refund reason" className={`${field} w-full`} />
                <select name="outcome" aria-label="What happens to the order" defaultValue="partial" className={`${field} w-full`}>
                  <option value="cancel">Cancel the order (full refund)</option>
                  <option value="partial">Partial refund, order continues</option>
                  <option value="none">Money only, no status change</option>
                </select>
                <select name="method" aria-label="Refund to" defaultValue="original" className={`${field} w-full`}>
                  <option value="original">Back to MoMo / card (Paystack)</option>
                  <option value="credit">As FaBraH store credit</option>
                </select>
              </ActionForm>
            ) : null}
          </Card>

          <Card className="space-y-2 text-sm">
            <CardTitle>Purchasing partner</CardTitle>
            <ActionForm action={partnerAction} submit="Save" inline variant="outline">
              <input type="hidden" name="orderId" value={order.id} />
              <select name="partner" defaultValue={order.partner} aria-label="Partner" className={field}>
                {PARTNERS.map((p) => (
                  <option key={p} value={p}>{PARTNER_LABELS[p]}</option>
                ))}
              </select>
            </ActionForm>
            {order.partnerOrderId ? <p>Partner order {order.partnerOrderId}</p> : null}
          </Card>

          {shipment ? (
            <Card className="space-y-1 text-sm">
              <CardTitle>Batch</CardTitle>
              <Link href={`/admin/batches/${shipment.shipment.id}`} className="font-medium underline">
                {shipment.shipment.batchCode}
              </Link>
              <p>
                {shipment.item.weightKg ? `${shipment.item.weightKg} kg` : "Not weighed"}
                {shipment.item.volumeCbm ? ` · ${shipment.item.volumeCbm} CBM` : ""}
              </p>
            </Card>
          ) : null}

          <Card className="space-y-1 text-sm">
            <CardTitle>WhatsApp updates</CardTitle>
            {notifications.length === 0 ? <p className="text-muted-foreground">None sent yet.</p> : null}
            <ul className="space-y-1">
              {notifications.map((n) => (
                <li key={n.id}>
                  {n.template} · <strong className={n.status === "failed" ? "text-kente-red" : undefined}>{n.status}</strong> ·{" "}
                  {n.createdAt.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "short", timeStyle: "short" })}
                  {n.error && n.status === "failed" ? <span className="block text-xs text-muted-foreground">{n.error}</span> : null}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </section>
  );
}
