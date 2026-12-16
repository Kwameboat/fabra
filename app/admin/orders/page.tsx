import Link from "next/link";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { StatusBadge } from "@/components/order/status-badge";
import { listAdminOrders } from "@/lib/admin/orders";
import { ORDER_STATUSES } from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/state-machine";
import { PARTNER_LABELS, PARTNERS } from "@/lib/partners";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import { bulkStatusAction } from "../actions";

export const metadata = { title: "Orders" };

interface Props {
  searchParams: Promise<{ status?: string; partner?: string; q?: string; page?: string }>;
}

export default async function AdminOrders({ searchParams }: Props) {
  const sp = await searchParams;
  const status = (ORDER_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as OrderStatus) : undefined;
  const partner = (PARTNERS as readonly string[]).includes(sp.partner ?? "") ? sp.partner : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, hasMore } = await listAdminOrders({ status, partner, q: sp.q, page });
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { status } : {}), ...(partner ? { partner } : {}), ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;

  return (
    <section>
      <PageTitle>Orders</PageTitle>
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <label className="grid gap-1 text-sm">
          Status
          <select name="status" defaultValue={status ?? ""} className={field}>
            <option value="">All</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Partner
          <select name="partner" defaultValue={partner ?? ""} className={field}>
            <option value="">All</option>
            {PARTNERS.map((p) => (
              <option key={p} value={p}>{PARTNER_LABELS[p]}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Order no. or phone
          <input name="q" defaultValue={sp.q} className={field} placeholder="FB-100042 or 024…" />
        </label>
        <button className="h-9 rounded-md bg-ink px-3 text-sm font-medium text-white">Filter</button>
      </form>

      <ActionForm action={bulkStatusAction} submit="Apply to ticked orders" inline>
        <Table>
          <thead>
            <tr>
              <th className="w-8">
                <span className="sr-only">Select</span>
              </th>
              <th>Order</th>
              <th>Status</th>
              <th>Customer</th>
              <th>Items</th>
              <th>Freight</th>
              <th>Partner</th>
              <th className="text-right">Total</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="text-muted-foreground">
                  No orders match.
                </td>
              </tr>
            ) : null}
            {rows.map((o) => (
              <tr key={o.id}>
                <td>
                  <input type="checkbox" name="orderId" value={o.id} aria-label={`Select ${orderNumberLabel(o.number)}`} className="size-4" />
                </td>
                <td>
                  <Link href={`/admin/orders/${o.id}`} className="font-medium underline">
                    {orderNumberLabel(o.number)}
                  </Link>
                  {o.balanceDueMinor > 0 ? <span className="ml-1 rounded bg-amber-100 px-1 text-xs">balance</span> : null}
                </td>
                <td>
                  <StatusBadge status={o.status} />
                </td>
                <td className="whitespace-nowrap">{formatPhone(o.phone)}</td>
                <td className="tabular-nums">{o.itemCount}</td>
                <td>{o.shippingMethod}</td>
                <td>{o.partner}</td>
                <td className="text-right tabular-nums">{formatMoney(o.totalMinor)}</td>
                <td className="whitespace-nowrap text-muted-foreground">{o.updatedAt.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "short", timeStyle: "short" })}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <label className="grid gap-1 text-sm">
          Move ticked orders to
          <select name="to" className={field} defaultValue="PURCHASING">
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Note (optional)
          <input name="note" className={field} />
        </label>
      </ActionForm>

      <div className="mt-4 flex gap-4 text-sm">
        {page > 1 ? <Link href={qs(page - 1)}>← Newer</Link> : null}
        {hasMore ? <Link href={qs(page + 1)}>Older →</Link> : null}
      </div>
    </section>
  );
}
