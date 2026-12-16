import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { StatusBadge } from "@/components/order/status-badge";
import { Card, CardTitle } from "@/components/ui/card";
import { getBatch } from "@/lib/admin/shipments";
import { formatMoney } from "@/lib/money";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import { addToBatchAction, arriveBatchAction, measureAction, removeFromBatchAction, shipBatchAction } from "../../actions";

export const metadata = { title: "Batch" };

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await getBatch(id);
  if (!data) notFound();
  const { shipment: s, items, ready } = data;
  const open = s.status === "open";
  const totalKg = items.reduce((sum, i) => sum + Number(i.item.weightKg ?? 0), 0);

  return (
    <section className="space-y-4">
      <PageTitle aside={<span className="rounded-full bg-white px-3 py-1 text-sm font-semibold">{s.status}</span>}>
        Batch {s.batchCode} · {s.method}
      </PageTitle>
      <p className="text-sm text-muted-foreground">
        {items.length} orders · {totalKg.toFixed(2)} kg weighed{s.carrier ? ` · ${s.carrier}` : ""}
        {s.tracking ? ` · tracking ${s.tracking}` : ""}
      </p>

      <Table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Customer</th>
            <th>Status</th>
            <th>Measured</th>
            <th>Freight balance</th>
            {open ? <th>Weigh / remove</th> : null}
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td colSpan={6} className="text-muted-foreground">
                No orders in this batch yet.
              </td>
            </tr>
          ) : null}
          {items.map(({ item, order, phone }) => (
            <tr key={item.id} data-testid="batch-row">
              <td>
                <Link href={`/admin/orders/${order.id}`} className="font-medium underline">
                  {orderNumberLabel(order.number)}
                </Link>
              </td>
              <td className="whitespace-nowrap">{formatPhone(phone)}</td>
              <td>
                <StatusBadge status={order.status} />
              </td>
              <td className="whitespace-nowrap">{item.weightKg ? `${item.weightKg} kg${item.volumeCbm ? ` · ${item.volumeCbm} CBM` : ""}` : "not yet"}</td>
              <td className="tabular-nums">{item.balanceRaisedMinor > 0 ? formatMoney(item.balanceRaisedMinor) : "none"}</td>
              {open ? (
                <td className="space-y-1">
                  <ActionForm action={measureAction} submit="Save" inline>
                    <input type="hidden" name="itemId" value={item.id} />
                    <input name="weightKg" inputMode="decimal" required placeholder="kg" aria-label={`Weight of ${orderNumberLabel(order.number)} in kg`} className={`${field} w-20`} defaultValue={item.weightKg ?? ""} />
                    {s.method === "sea" ? <input name="volumeCbm" inputMode="decimal" required placeholder="CBM" aria-label="Volume in CBM" className={`${field} w-20`} defaultValue={item.volumeCbm ?? ""} /> : null}
                  </ActionForm>
                  <ActionForm action={removeFromBatchAction} submit="Remove" variant="ghost">
                    <input type="hidden" name="shipmentId" value={s.id} />
                    <input type="hidden" name="orderId" value={order.id} />
                  </ActionForm>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Table>

      <div className="grid gap-4 lg:grid-cols-2">
        {open ? (
          <Card className="space-y-2">
            <CardTitle>Add orders</CardTitle>
            <p className="text-sm text-muted-foreground">Quality-checked {s.method} orders that aren&apos;t in a batch.</p>
            {ready.length === 0 ? (
              <p className="text-sm">None ready.</p>
            ) : (
              <ActionForm action={addToBatchAction} submit="Add ticked orders">
                <input type="hidden" name="shipmentId" value={s.id} />
                <div className="flex flex-wrap gap-3">
                  {ready.map((o) => (
                    <label key={o.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="orderId" value={o.id} className="size-4" /> {o.label}
                    </label>
                  ))}
                </div>
              </ActionForm>
            )}
          </Card>
        ) : null}
        <Card className="space-y-2">
          <CardTitle>{open ? "Ship the batch" : s.status === "shipped" ? "Arrival" : "Done"}</CardTitle>
          {open ? (
            <ActionForm action={shipBatchAction} submit="Mark shipped">
              <input type="hidden" name="shipmentId" value={s.id} />
              <input name="carrier" placeholder="Forwarder" defaultValue={s.carrier ?? ""} aria-label="Forwarder" className={`${field} w-full`} />
              <input name="tracking" placeholder="Tracking / AWB / B/L number" aria-label="Tracking number" className={`${field} w-full`} />
              <p className="text-xs text-muted-foreground">Every order must be weighed first. All orders move to “On the way to Ghana”.</p>
            </ActionForm>
          ) : null}
          {s.status === "shipped" ? (
            <ActionForm action={arriveBatchAction} submit="Mark arrived in Ghana">
              <input type="hidden" name="shipmentId" value={s.id} />
            </ActionForm>
          ) : null}
          {s.status === "arrived" ? <p className="text-sm">Arrived {s.arrivedAt?.toLocaleDateString("en-GB")}. Move each order on from the orders page.</p> : null}
        </Card>
      </div>
    </section>
  );
}
