import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { LEAD_STATUSES, leadLabel, listLeads, type LeadStatus } from "@/lib/shipping/leads";
import { routeLabel, type ParsedEstimateInput } from "@/lib/shipping/service";

export const metadata = { title: "Shipping leads" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = (LEAD_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as LeadStatus) : undefined;
  const rows = await listLeads(status);
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/shipping" className="text-sm underline">Shipping estimator</Link>}>Shipping leads</PageTitle>
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        <Link href="/admin/leads" className={!status ? "font-bold underline" : "underline"}>
          All
        </Link>
        {LEAD_STATUSES.map((s) => (
          <Link key={s} href={`/admin/leads?status=${s}`} className={status === s ? "font-bold underline" : "underline"}>
            {s}
          </Link>
        ))}
      </nav>
      <Table>
        <thead>
          <tr>
            <th>Lead</th>
            <th>Contact</th>
            <th>Route</th>
            <th>Status</th>
            <th>Quote</th>
            <th>Received</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="text-muted-foreground">
                No leads.
              </td>
            </tr>
          ) : null}
          {rows.map(({ lead, estimate }) => (
            <tr key={lead.id} data-testid="lead-row">
              <td>
                <Link href={`/admin/leads/${lead.id}`} className="font-medium underline">
                  {leadLabel(lead.id)}
                </Link>
              </td>
              <td>
                {lead.contactName}
                <span className="block text-xs text-muted-foreground">{formatPhone(lead.whatsappPhone)}</span>
              </td>
              <td>{estimate ? routeLabel(estimate.inputs as ParsedEstimateInput) : "No estimate"}</td>
              <td>{lead.status}</td>
              <td>{lead.firmQuoteMinor ? formatMoney(lead.firmQuoteMinor) : ""}</td>
              <td>{lead.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
