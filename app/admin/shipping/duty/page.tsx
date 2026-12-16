import Link from "next/link";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listDuty } from "@/lib/admin/shipping";
import { formatComponents, parseComponents } from "@/lib/duty/components";
import { checkDutySourcesAction, dutyAction, dutyProposalAction, dutySourceAction, loadGhanaRatesAction } from "../actions";
import { listDutyWatch } from "@/lib/duty/watch";

export const metadata = { title: "Duty config" };

type Row = Awaited<ReturnType<typeof listDuty>>[number];

function DutyFields({ d }: { d?: Row }) {
  const comps = formatComponents(parseComponents(d?.components));
  return (
    <>
      <label className="grid gap-1 text-sm">
        Country
        <input name="country" required defaultValue={d?.country ?? "GH"} maxLength={2} readOnly={!!d} className={`${field} w-20 uppercase`} />
      </label>
      <label className="grid gap-1 text-sm">
        Item category
        <input name="itemCategory" required defaultValue={d?.itemCategory} readOnly={!!d} className={`${field} w-44`} />
      </label>
      <label className="grid min-w-72 flex-1 gap-1 text-sm">
        {'Components (% of CIF; add "on CIF+duty" for VAT, NHIL, GETFund)'}
        <input name="components" required defaultValue={comps} placeholder="Import duty: 20; VAT: 15 on CIF+duty" className={field} />
      </label>
      <label className="grid w-full gap-1 text-sm">
        Notes and sources
        <input name="notes" defaultValue={d?.notes ?? ""} className={field} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="verified" defaultChecked={d?.verified ?? false} className="size-4" /> Confirmed by a licensed customs broker
      </label>
    </>
  );
}

export default async function DutyPage() {
  const [rows, watch] = await Promise.all([listDuty(), listDutyWatch()]);
  const when = (d: Date | null) => (d ? d.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" }) : "never");
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/shipping" className="text-sm underline">Shipping estimator</Link>}>Duty and tax config</PageTitle>
      <p className="text-sm text-muted-foreground">
        Used for duty estimates in quotes and the shipping estimator. Rates are never hard-coded: this page is the only source. Until a row is confirmed, customers are
        told the figure is still being checked.
      </p>
      {watch.pending.length ? (
        <Card className="border-amber-400">
          <h2 className="mb-1 font-semibold">Rate changes waiting for approval ({watch.pending.length})</h2>
          <p className="mb-3 text-sm text-muted-foreground">Found on the official pages below. Prices only change when you approve. Read the page first if anything looks off.</p>
          <ul className="space-y-3">
            {watch.pending.map((p) => (
              <li key={p.id} className="rounded-md border p-3 text-sm">
                <p className="font-medium">
                  {p.country} · {p.itemCategory}
                </p>
                <p>{p.summary}</p>
                <p className="text-muted-foreground">
                  Now: {formatComponents(parseComponents(p.oldComponents))}
                  <br />
                  New: {formatComponents(parseComponents(p.components))}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <ActionForm action={dutyProposalAction} submit="Approve" inline>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="decision" value="approve" />
                  </ActionForm>
                  <ActionForm action={dutyProposalAction} submit="Reject" variant="outline" inline>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="decision" value="reject" />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <h2 className="mb-1 font-semibold">Official rate pages</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Checked every day at 04:00. When a page changes, the VAT, NHIL, GETFund, ECOWAS, AU, EXIM and Special Import Levy rates are read from it and any difference shows up above for approval.
          Import duty bands per HS code still come from a customs broker.
        </p>
        <ul className="mb-3 space-y-2 text-sm">
          {watch.sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <a href={s.url} className="underline" target="_blank" rel="noreferrer">
                {s.label}
              </a>
              <span className="text-muted-foreground">
                {s.active ? "" : "Off · "}Checked {when(s.lastCheckedAt)} · Last changed {when(s.lastChangedAt)}
              </span>
              {s.lastError ? <span className="text-destructive">{s.lastError}</span> : null}
              <ActionForm action={dutySourceAction} submit={s.active ? "Switch off" : "Switch on"} variant="outline" inline>
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="active" value={s.active ? "false" : "true"} />
              </ActionForm>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-4">
          <ActionForm action={checkDutySourcesAction} submit="Check now" inline />
          <ActionForm action={loadGhanaRatesAction} submit="Load GRA published Ghana rates" variant="outline" inline />
          <ActionForm action={dutySourceAction} submit="Watch page" variant="outline" inline>
            <input name="url" required placeholder="https://gra.gov.gh/…" aria-label="Official page address" className={`${field} w-72`} />
            <input name="label" placeholder="Label" aria-label="Label" className={`${field} w-44`} />
          </ActionForm>
        </div>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Add a category</h2>
        <ActionForm action={dutyAction} submit="Add" inline>
          <DutyFields />
        </ActionForm>
      </Card>
      {rows.map((d) => (
        <Card key={d.id} className={d.verified ? undefined : "border-amber-400"}>
          <ActionForm action={dutyAction} submit="Save" inline>
            <DutyFields d={d} />
          </ActionForm>
        </Card>
      ))}
    </section>
  );
}
