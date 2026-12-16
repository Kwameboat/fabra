import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listPickups } from "@/lib/admin/config";
import { GH_REGIONS } from "@/lib/pricing/delivery";
import { pickupAction } from "../../actions";

export const metadata = { title: "Pickup points" };

type Row = Awaited<ReturnType<typeof listPickups>>[number];

function PickupFields({ p }: { p?: Row }) {
  return (
    <>
      {p ? <input type="hidden" name="id" value={p.id} /> : null}
      {(
        [
          ["name", "Name", p?.name, true],
          ["city", "Town or city", p?.city, true],
          ["address", "Address", p?.address, true],
          ["gpsCode", "GhanaPostGPS", p?.gpsCode, false],
          ["phone", "Phone", p?.phone, false],
          ["hours", "Opening hours", p?.hours, false],
        ] as const
      ).map(([name, label, value, required]) => (
        <label key={name} className="grid gap-1 text-sm">
          {label}
          <input name={name} required={required} defaultValue={value ?? ""} className={field} />
        </label>
      ))}
      <label className="grid gap-1 text-sm">
        Region
        <select name="region" defaultValue={p?.region ?? "Greater Accra"} className={field}>
          {GH_REGIONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={p?.active ?? true} className="size-4" /> Active
      </label>
    </>
  );
}

export default async function PickupsPage() {
  const rows = await listPickups();
  return (
    <section className="space-y-4">
      <PageTitle>Pickup points</PageTitle>
      <Card>
        <h2 className="mb-2 font-semibold">Add a pickup point</h2>
        <ActionForm action={pickupAction} submit="Add" inline>
          <PickupFields />
        </ActionForm>
      </Card>
      {rows.map((p) => (
        <Card key={p.id} className={p.active ? undefined : "opacity-60"}>
          <ActionForm action={pickupAction} submit="Save" inline>
            <PickupFields p={p} />
          </ActionForm>
        </Card>
      ))}
    </section>
  );
}
