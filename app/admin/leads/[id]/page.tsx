import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { formatPhone, toWhatsAppId } from "@/lib/phone";
import { getLead, LEAD_STATUSES, leadLabel, leadPayUrl } from "@/lib/shipping/leads";
import { METHOD_LABELS, routeLabel, type ParsedEstimateInput } from "@/lib/shipping/service";
import type { EstimateResult } from "@/lib/shipping/estimate";
import { leadQuoteAction, leadUpdateAction } from "../../shipping/actions";

export const metadata = { title: "Shipping lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = /^[0-9a-f-]{36}$/.test(id) ? await getLead(id) : null;
  if (!data) notFound();
  const { lead, estimate, payments, photoUrls, staff } = data;
  const inputs = estimate?.inputs as ParsedEstimateInput | undefined;
  const results = estimate?.results as EstimateResult | undefined;

  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/leads" className="text-sm underline">All leads</Link>}>Lead {leadLabel(lead.id)}</PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-1 text-sm">
          <CardTitle>Contact</CardTitle>
          <p>{lead.contactName}</p>
          <p>
            <a href={`https://wa.me/${toWhatsAppId(lead.whatsappPhone)}`} target="_blank" rel="noopener noreferrer" className="underline">
              {formatPhone(lead.whatsappPhone)} (open WhatsApp)
            </a>
          </p>
          {lead.pickupAddress ? <p>Pickup: {lead.pickupAddress}</p> : null}
          {lead.preferredDate ? <p>Preferred date: {lead.preferredDate}</p> : null}
          {lead.notes ? <p className="whitespace-pre-wrap">Notes: {lead.notes}</p> : null}
          <p data-testid="lead-status">Status: {lead.status}</p>
          {photoUrls.length ? (
            <div className="flex flex-wrap gap-2 pt-2">
              {photoUrls.map((u) => (
                <a key={u} href={u} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs */}
                  <img src={u} alt="Goods photo" className="size-24 rounded object-cover" />
                </a>
              ))}
            </div>
          ) : null}
        </Card>

        <Card className="space-y-1 text-sm">
          <CardTitle>Estimate</CardTitle>
          {inputs && results ? (
            <>
              <p className="font-medium">{routeLabel(inputs)}</p>
              <p>
                {inputs.packages.map((p, i) => (
                  <span key={i} className="block">
                    {p.quantity} × {p.lengthCm}×{p.widthCm}×{p.heightCm} {inputs.units.length}, {p.weightKg} {inputs.units.weight}
                    {p.preset ? ` (${p.preset})` : ""}
                  </span>
                ))}
              </p>
              <p>
                Cargo: {inputs.cargoType}
                {inputs.description ? ` · ${inputs.description}` : ""}
                {inputs.declaredValue ? ` · value ${inputs.declaredValue.amount} ${inputs.declaredValue.currency}` : ""}
              </p>
              <ul>
                {results.methods.map((m) => (
                  <li key={m.method}>
                    {METHOD_LABELS[m.method]}: {formatMoney(m.lowMinor)}–{formatMoney(m.highMinor)} ({m.transitDaysMin}–{m.transitDaysMax} d)
                  </li>
                ))}
                {results.noRates ? <li>No instant rate for this route.</li> : null}
              </ul>
              <Link href={`/ship/e/${estimate!.shareId}`} className="underline">
                Open the customer&apos;s estimate
              </Link>
            </>
          ) : (
            <p>No estimate attached.</p>
          )}
        </Card>

        <Card className="space-y-2">
          <CardTitle>Status and owner</CardTitle>
          <ActionForm action={leadUpdateAction} submit="Update" inline>
            <input type="hidden" name="leadId" value={lead.id} />
            <select name="status" defaultValue={lead.status} aria-label="Lead status" className={field}>
              {LEAD_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select name="assignedTo" defaultValue={lead.assignedTo ?? ""} aria-label="Assigned to" className={field}>
              <option value="">Unassigned</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name ?? formatPhone(s.phone)}
                </option>
              ))}
            </select>
          </ActionForm>
        </Card>

        <Card className="space-y-2">
          <CardTitle>Send a firm quote</CardTitle>
          <p className="text-sm text-muted-foreground">Sends the price and a Paystack payment link on WhatsApp. Leave &quot;pay now&quot; empty to ask for the full amount.</p>
          <ActionForm action={leadQuoteAction} submit="Send quote on WhatsApp" inline>
            <input type="hidden" name="leadId" value={lead.id} />
            <input name="quote" inputMode="decimal" placeholder="Quote in GH₵" aria-label="Firm quote (GH₵)" className={field} />
            <input name="pay" inputMode="decimal" placeholder="Deposit in GH₵ (optional)" aria-label="Pay now (GH₵)" className={field} />
          </ActionForm>
          {payments.length ? (
            <ul className="text-sm">
              {payments.map((p) => (
                <li key={p.id} data-testid="lead-payment">
                  {formatMoney(p.amountMinor)} · {p.status}
                  {p.status === "pending" ? (
                    <>
                      {" "}
                      ·{" "}
                      <a href={leadPayUrl(p.reference)} className="underline">
                        payment link
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      </div>
    </section>
  );
}
