import Link from "next/link";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { listTickets } from "@/lib/admin/assistant";
import { orderNumberLabel } from "@/lib/payments/reference";
import { formatPhone } from "@/lib/phone";
import { ticketStatusAction } from "../assistant/actions";

export const metadata = { title: "Support tickets" };

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const filter = status === "resolved" || status === "open" || status === "pending" ? status : undefined;
  const tickets = await listTickets(filter);
  return (
    <section className="space-y-4">
      <PageTitle
        aside={
          <div className="flex gap-3 text-sm">
            <Link href="/admin/tickets" className="underline">
              Open & pending
            </Link>
            <Link href="/admin/tickets?status=resolved" className="underline">
              Resolved
            </Link>
          </div>
        }
      >
        Support tickets
      </PageTitle>
      <p className="text-sm text-muted-foreground">Hand-offs from {`the assistant`}: reply to the customer on WhatsApp, then mark resolved.</p>
      <Table>
        <thead>
          <tr>
            <th>Summary</th>
            <th>Customer</th>
            <th>Order</th>
            <th>Opened</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {tickets.map(({ t, phone, orderNumber }) => (
            <tr key={t.id}>
              <td className="max-w-md">
                {t.summary}
                {t.conversationId ? (
                  <Link href={`/admin/assistant/conversations/${t.conversationId}`} className="ml-1 text-xs underline">
                    chat
                  </Link>
                ) : null}
              </td>
              <td>{phone ? formatPhone(phone) : "Guest"}</td>
              <td>{orderNumber && t.orderId ? <Link href={`/admin/orders/${t.orderId}`} className="underline">{orderNumberLabel(orderNumber)}</Link> : ""}</td>
              <td>{t.createdAt.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "short", timeStyle: "short" })}</td>
              <td>
                <ActionForm action={ticketStatusAction} submit="Set" inline variant="outline">
                  <input type="hidden" name="ticketId" value={t.id} />
                  <select name="status" defaultValue={t.status} aria-label="Ticket status" className={field}>
                    <option value="open">open</option>
                    <option value="pending">pending</option>
                    <option value="resolved">resolved</option>
                  </select>
                </ActionForm>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
