import Link from "next/link";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listPresetsAdmin } from "@/lib/admin/shipping";
import { CARGO_TYPES } from "@/lib/shipping/types";
import { presetAction } from "../actions";

export const metadata = { title: "Item presets" };

type Row = Awaited<ReturnType<typeof listPresetsAdmin>>[number];

function PresetFields({ p }: { p?: Row }) {
  const n = (label: string, name: string, value?: string | number | null, w = "w-24") => (
    <label className="grid gap-1 text-sm">
      {label}
      <input name={name} required defaultValue={value ?? ""} className={`${field} ${w}`} />
    </label>
  );
  return (
    <>
      {p ? <input type="hidden" name="id" value={p.id} /> : null}
      {n("Icon", "icon", p?.icon, "w-16")}
      {n("Name", "name", p?.name, "w-48")}
      {n("Slug", "slug", p?.slug, "w-36")}
      {n("Duty category", "category", p?.category, "w-40")}
      <label className="grid gap-1 text-sm">
        Cargo type
        <select name="cargoType" defaultValue={p?.cargoType ?? "general"} className={field}>
          {CARGO_TYPES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {n("Weight kg", "weightKg", p?.weightKg)}
      {n("L cm", "lengthCm", p?.lengthCm, "w-20")}
      {n("W cm", "widthCm", p?.widthCm, "w-20")}
      {n("H cm", "heightCm", p?.heightCm, "w-20")}
      {n("Order", "sortOrder", p?.sortOrder ?? 0, "w-16")}
      {p ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="delete" className="size-4" /> Delete
        </label>
      ) : null}
    </>
  );
}

export default async function PresetsPage() {
  const rows = await listPresetsAdmin();
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/shipping" className="text-sm underline">Shipping estimator</Link>}>Item presets</PageTitle>
      <p className="text-sm text-muted-foreground">Typical packed weight and size for common items. The duty category must match a duty config category (or &quot;default&quot;).</p>
      <Card>
        <h2 className="mb-2 font-semibold">Add a preset</h2>
        <ActionForm action={presetAction} submit="Add preset" inline>
          <PresetFields />
        </ActionForm>
      </Card>
      {rows.map((p) => (
        <Card key={p.id}>
          <ActionForm action={presetAction} submit="Save" inline>
            <PresetFields p={p} />
          </ActionForm>
        </Card>
      ))}
    </section>
  );
}
