import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { StatusBadge } from "@/components/order/status-badge";
import { Card, CardTitle } from "@/components/ui/card";
import { getCustomer } from "@/lib/admin/customers";
import { requireStaff } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import { creditAction, roleAction } from "../../actions";
import { creditBalance, creditHistory } from "@/lib/credits/service";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [me, data, credit, creditRows] = await Promise.all([requireStaff(), getCustomer(id), creditBalance(id), creditHistory(id)]);
  if (!data) notFound();
  const { user, orders, addresses } = data;
  return (
    <section className="space-y-4">
      <PageTitle>{user.deletedAt ? "Deleted account" : formatPhone(user.phone)}</PageTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-1 text-sm">
          <CardTitle>Profile</CardTitle>
          <p>Name: {user.name ?? "not given"}</p>
          <p>Role: {user.role}</p>
          <p>WhatsApp updates: {user.whatsappOptIn ? "on" : "off"}</p>
          <p>Consent: {user.consentAt ? user.consentAt.toLocaleString("en-GB") : "not recorded"}</p>
          <p>Joined {user.createdAt.toLocaleDateString("en-GB")}</p>
          {me.role === "admin" && me.id !== user.id && !user.deletedAt ? (
            <ActionForm action={roleAction} submit="Change role" inline variant="outline">
              <input type="hidden" name="userId" value={user.id} />
              <select name="role" defaultValue={user.role} aria-label="Role" className={field}>
                <option value="customer">customer</option>
                <option value="staff">staff</option>
                <option value="admin">admin</option>
              </select>
            </ActionForm>
          ) : null}
        </Card>
        <Card className="space-y-1 text-sm lg:col-span-2">
          <CardTitle>Addresses</CardTitle>
          {addresses.length === 0 ? <p className="text-muted-foreground">None saved.</p> : null}
          {addresses.map((a) => (
            <p key={a.id}>{[a.label, a.area, a.landmark, a.city, a.region, a.gpsCode].filter(Boolean).join(", ")}</p>
          ))}
        </Card>
      </div>
      <Card className="space-y-2 text-sm">
        <CardTitle>Store credit: {formatMoney(credit)}</CardTitle>
        {creditRows.slice(0, 10).map((c) => (
          <p key={c.id}>
            {c.amountMinor > 0 ? "+" : "−"}
            {formatMoney(Math.abs(c.amountMinor))} · {c.reason} · {c.createdAt.toLocaleDateString("en-GB")}
          </p>
        ))}
        {me.role === "admin" && !user.deletedAt ? (
          <ActionForm action={creditAction} submit="Adjust credit" inline variant="outline">
            <input type="hidden" name="userId" value={user.id} />
            <input name="amount" placeholder="GH₵ (e.g. 20 or -5)" aria-label="Credit amount" className={field} />
            <input name="reason" placeholder="Reason" aria-label="Credit reason" className={field} />
          </ActionForm>
        ) : null}
      </Card>
      <h2 className="text-lg font-semibold">Orders</h2>
      <Table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Status</th>
            <th className="text-right">Total</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>
                <Link href={`/admin/orders/${o.id}`} className="font-medium underline">
                  {orderNumberLabel(o.number)}
                </Link>
              </td>
              <td>
                <StatusBadge status={o.status} />
              </td>
              <td className="text-right tabular-nums">{formatMoney(o.totalMinor)}</td>
              <td>{o.createdAt.toLocaleDateString("en-GB")}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="text-sm text-muted-foreground">Conversations and support tickets appear here once the assistant arrives (M6).</p>
    </section>
  );
}
