import Link from "next/link";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/order/status-badge";
import { requireUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { listOrders } from "@/lib/orders/queries";
import { orderNumberLabel } from "@/lib/payments/reference";

export const metadata = { title: "My orders" };

export default async function OrdersPage() {
  const user = await requireUser("/orders");
  const rows = await listOrders(user.id);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">My orders</h1>
      {rows.length === 0 ? (
        <Card className="space-y-2">
          <p>No orders yet.</p>
          <Link href="/" className="font-medium underline">
            Paste a product link to get started
          </Link>
        </Card>
      ) : (
        <ul className="space-y-3">
          {rows.map(({ order, itemCount }) => (
            <li key={order.id}>
              <Link href={`/orders/${order.id}`} className="block">
                <Card className="flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold">{orderNumberLabel(order.number)}</p>
                    <p className="text-sm text-muted-foreground">
                      {itemCount} item{itemCount === 1 ? "" : "s"} · {order.createdAt.toLocaleDateString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium" })}
                    </p>
                    <StatusBadge status={order.status} />
                  </div>
                  <p className="font-bold tabular-nums">{formatMoney(order.totalMinor)}</p>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
