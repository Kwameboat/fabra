import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { RateCardFields } from "@/components/admin/rate-card-fields";
import { PageTitle, Table } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listRateCards } from "@/lib/admin/shipping";
import { countryName } from "@/lib/shipping/countries";
import { METHOD_LABELS, estimatorAnalytics } from "@/lib/shipping/service";
import { pendingDutyProposalCount } from "@/lib/duty/watch";
import { env } from "@/lib/env";
import { importRatesAction, rateCardAction, syncForwarderAction } from "./actions";

export const metadata = { title: "Shipping rates" };

export default async function ShippingAdminPage() {
  const [cards, stats, dutyChanges] = await Promise.all([listRateCards(), estimatorAnalytics(30), pendingDutyProposalCount()]);
  const live = [env().DHL_EXPRESS_API_KEY ? "DHL Express" : null, env().SEARATES_API_KEY ? "SeaRates" : null].filter(Boolean);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="space-y-4">
      <PageTitle
        aside={
          <div className="flex gap-3 text-sm">
            <Link href="/admin/leads" className="underline">
              Leads inbox
            </Link>
            <Link href="/admin/shipping/presets" className="underline">
              Item presets
            </Link>
            <Link href="/admin/shipping/duty" className="underline">
              Duty config{dutyChanges ? ` (${dutyChanges} to approve)` : ""}
            </Link>
          </div>
        }
      >
        Shipping estimator
      </PageTitle>
      <p className="text-sm text-muted-foreground">
        Live carrier prices: {env().LIVE_CARRIER_RATES && live.length ? `on (${live.join(", ")}). They replace rate cards for the same method when the carrier answers in time.` : "off. Estimates use the rate cards below."}
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-muted-foreground">Estimates (30 days)</p>
          <p className="text-2xl font-bold">{stats.estimates}</p>
        </Card>
        <Card>
          <p className="text-sm text-muted-foreground">Leads · estimate → lead</p>
          <p className="text-2xl font-bold">
            {stats.leads} · {stats.estimates ? Math.round((stats.leads / stats.estimates) * 100) : 0}%
          </p>
        </Card>
        <Card>
          <p className="text-sm text-muted-foreground">Booked · lead → booking</p>
          <p className="text-2xl font-bold">
            {stats.booked} · {stats.leads ? Math.round((stats.booked / stats.leads) * 100) : 0}%
          </p>
        </Card>
      </div>

      <Card className="space-y-2">
        <h2 className="font-semibold">Searched routes with no rates (30 days)</h2>
        {stats.missing.length === 0 ? (
          <p className="text-sm text-muted-foreground">None. Every route people asked about had a price.</p>
        ) : (
          <ul className="text-sm">
            {stats.missing.map((m) => (
              <li key={`${m.origin}-${m.dest}`}>
                {countryName(m.origin)} → {countryName(m.dest)}: {m.n} search{m.n === 1 ? "" : "es"}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="space-y-2">
        <h2 className="font-semibold">Import or export rate cards (CSV)</h2>
        <p className="text-sm text-muted-foreground">
          Export to see the format. Rows with an id update that lane; rows without one add a lane. Money is in the card&apos;s currency, surcharges in percent, weight
          breaks as <code>kg:rate</code> separated by semicolons. The whole file is checked first; nothing is imported if a row is wrong.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <Link href="/admin/shipping/rates/export" prefetch={false} className="text-sm font-medium underline">
            Download rate cards (CSV)
          </Link>
          <ActionForm action={importRatesAction} submit="Import CSV" inline>
            <input type="file" name="file" accept=".csv,text/csv" aria-label="Rate card CSV" className="text-sm" />
          </ActionForm>
          {env().FORWARDER_SHEET_URL ? (
            <ActionForm action={syncForwarderAction} submit={`Sync ${env().FORWARDER_SHEET_NAME || "forwarder"} sheet now`} variant="outline" inline />
          ) : null}
        </div>
      </Card>

      <Table>
        <thead>
          <tr>
            <th>Lane</th>
            <th>Method</th>
            <th>Cargo</th>
            <th>Transit</th>
            <th>Valid</th>
            <th>Forwarder</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => {
            const live = c.active && c.validFrom <= today && (!c.validTo || c.validTo >= today);
            return (
              <tr key={c.id} className={live ? undefined : "opacity-60"} data-testid="rate-card-row">
                <td>
                  <Link href={`/admin/shipping/rates/${c.id}`} className="font-medium underline">
                    {c.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {c.originCountry ? countryName(c.originCountry) : c.originRegion}
                    {c.originCity ? ` (${c.originCity})` : ""} → {countryName(c.destCountry)}
                    {c.isPlaceholder ? " · PLACEHOLDER" : ""} · v{c.version}
                  </span>
                </td>
                <td>{METHOD_LABELS[c.method]}</td>
                <td>{c.cargoType}</td>
                <td>
                  {c.transitDaysMin}–{c.transitDaysMax} d
                </td>
                <td>
                  {c.validFrom} → {c.validTo ?? "open"}
                  {!c.active ? " · off" : ""}
                </td>
                <td>{c.forwarder}</td>
              </tr>
            );
          })}
        </tbody>
      </Table>

      <Card>
        <h2 className="mb-2 font-semibold">Add a lane</h2>
        <ActionForm action={rateCardAction} submit="Add rate card" inline>
          <RateCardFields r={{ valid_from: today }} />
        </ActionForm>
      </Card>
    </section>
  );
}
