import Link from "next/link";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listDuty } from "@/lib/admin/shipping";
import { dutyAction } from "../actions";

export const metadata = { title: "Duty config" };

type Row = Awaited<ReturnType<typeof listDuty>>[number];

function DutyFields({ d }: { d?: Row }) {
  const comps = ((d?.components as { name: string; rateBps: number }[] | undefined) ?? []).map((c) => `${c.name}: ${c.rateBps / 100}`).join("; ");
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
        Components (% of CIF value)
        <input name="components" required defaultValue={comps} placeholder="Import duty: 20; VAT: 15" className={field} />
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
  const rows = await listDuty();
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/shipping" className="text-sm underline">Shipping estimator</Link>}>Duty and tax config</PageTitle>
      <p className="text-sm text-muted-foreground">
        Used for duty estimates in quotes and the shipping estimator. Rates are never hard-coded: this page is the only source. Until a row is confirmed, customers are
        told the figure is still being checked.
      </p>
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
