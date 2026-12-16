import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { listProhibited } from "@/lib/admin/config";
import { prohibitedAction } from "../../actions";

export const metadata = { title: "Prohibited items" };

const RULES = [
  ["prohibited", "Prohibited: never buy or ship"],
  ["restricted", "Restricted: needs a permit, blocked from self-service"],
  ["sea_only", "Sea only"],
  ["surcharge", "Special goods surcharge (air)"],
] as const;

type Row = Awaited<ReturnType<typeof listProhibited>>[number];

function RuleFields({ r }: { r?: Row }) {
  return (
    <>
      {r ? <input type="hidden" name="id" value={r.id} /> : null}
      <label className="grid gap-1 text-sm">
        Name
        <input name="name" required defaultValue={r?.name} className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Rule
        <select name="rule" defaultValue={r?.rule ?? "prohibited"} className={field}>
          {RULES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-72 flex-1 gap-1 text-sm">
        Keywords (comma separated, English and Chinese)
        <input name="keywords" required defaultValue={r?.keywords.join(", ")} className={field} />
      </label>
      <label className="grid w-full gap-1 text-sm">
        Message shown to customers
        <input name="message" required defaultValue={r?.message} className={field} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={r?.active ?? true} className="size-4" /> Active
      </label>
    </>
  );
}

export default async function ProhibitedPage() {
  const rows = await listProhibited();
  return (
    <section className="space-y-4">
      <PageTitle>Prohibited and restricted items</PageTitle>
      <p className="text-sm text-muted-foreground">Quotes and the assistant check product titles and categories against these keywords.</p>
      <Card>
        <h2 className="mb-2 font-semibold">Add a rule</h2>
        <ActionForm action={prohibitedAction} submit="Add rule" inline>
          <RuleFields />
        </ActionForm>
      </Card>
      {rows.map((r) => (
        <Card key={r.id} className={r.active ? undefined : "opacity-60"}>
          <ActionForm action={prohibitedAction} submit="Save" inline>
            <RuleFields r={r} />
          </ActionForm>
        </Card>
      ))}
    </section>
  );
}
