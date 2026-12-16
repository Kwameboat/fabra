import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/order/status-badge";
import { dashboardStats } from "@/lib/admin/dashboard";
import { statusCounts } from "@/lib/admin/orders";
import { formatMoney } from "@/lib/money";
import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/state-machine";
import { orderNumberLabel } from "@/lib/payments/reference";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboard() {
  const [stats, counts] = await Promise.all([dashboardStats(), statusCounts()]);
  const tiles = [
    { label: "Orders paid today", value: String(stats.ordersToday) },
    { label: "Money in today", value: formatMoney(stats.revenueTodayMinor) },
    { label: "Stuck orders", value: String(stats.stuck.length), alert: stats.stuck.length > 0 },
    { label: "WhatsApp failures (24h)", value: String(stats.whatsappFailures24h), alert: stats.whatsappFailures24h > 0 },
  ];
  return (
    <section>
      <PageTitle>Dashboard</PageTitle>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className={t.alert ? "border-amber-400" : undefined}>
            <p className="text-sm text-muted-foreground">{t.label}</p>
            <p className="text-2xl font-bold tabular-nums" data-testid={`tile-${t.label}`}>
              {t.value}
            </p>
          </Card>
        ))}
      </div>

      <h2 className="mb-2 text-lg font-semibold">Orders by status</h2>
      <div className="mb-6 flex flex-wrap gap-2">
        {(Object.entries(counts) as [OrderStatus, number][]).map(([s, n]) => (
          <Link key={s} href={`/admin/orders?status=${s}`} className="rounded-full border bg-white px-3 py-1 text-sm hover:bg-secondary">
            {STATUS_LABELS[s]} <span className="font-semibold tabular-nums">{n}</span>
          </Link>
        ))}
      </div>

      <h2 className="mb-2 text-lg font-semibold">Stuck too long</h2>
      {stats.stuck.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing is stuck.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Status</th>
              <th>For</th>
            </tr>
          </thead>
          <tbody>
            {stats.stuck.slice(0, 50).map((o) => (
              <tr key={o.id}>
                <td>
                  <Link href={`/admin/orders/${o.id}`} className="font-medium underline">
                    {orderNumberLabel(o.number)}
                  </Link>
                </td>
                <td>
                  <StatusBadge status={o.status} />
                </td>
                <td className="tabular-nums">{o.hours >= 48 ? `${Math.floor(o.hours / 24)} days` : `${o.hours} h`}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </section>
  );
}
