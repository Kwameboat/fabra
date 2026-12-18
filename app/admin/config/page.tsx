import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card, CardTitle } from "@/components/ui/card";
import { latestFxRows, listPricingConfig } from "@/lib/admin/config";
import { pricingConfigAction, fxAction } from "../actions";

export const metadata = { title: "Pricing & FX" };

export default async function ConfigPage() {
  const [rows, fx] = await Promise.all([listPricingConfig(), latestFxRows()]);
  const placeholders = rows.filter((r) => r.isPlaceholder).length;
  return (
    <section className="space-y-4">
      <PageTitle>Pricing & FX</PageTitle>
      {placeholders > 0 ? (
        <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm">
          {placeholders} setting{placeholders === 1 ? " is" : "s are"} still a placeholder. Set real values before launch; saving a value clears its flag.
        </p>
      ) : null}

      <Card className="space-y-3">
        <CardTitle>Exchange rates</CardTitle>
        <p className="text-sm text-muted-foreground">A manual rate is used by new quotes straight away and stays until a newer rate is stored. Existing quotes keep the rate they were made with.</p>
        {fx.map((r) => (
          <ActionForm key={r.pair} action={fxAction} submit="Set rate" inline>
            <input type="hidden" name="pair" value={r.pair} />
            <label className="grid gap-1 text-sm">
              {r.pair.replace("_", " → ")}
              <input name="rate" defaultValue={r.rate ?? ""} inputMode="decimal" className={`${field} w-36`} />
            </label>
            <span className="pb-2 text-xs text-muted-foreground">
              {r.source ?? "none"}
              {r.at ? ` · ${r.at.toLocaleString("en-GB", { timeZone: "Africa/Accra" })}` : ""}
            </span>
          </ActionForm>
        ))}
      </Card>

      <Card className="space-y-4">
        <CardTitle>Pricing settings</CardTitle>
        <p className="text-sm text-muted-foreground">Money is in minor units (pesewas, fen); percentages in basis points (100 = 1%). Values are JSON.</p>
        {rows.map((r) => (
          <ActionForm key={r.key} action={pricingConfigAction} submit="Save" className="border-t pt-3">
            <input type="hidden" name="key" value={r.key} />
            <label className="grid gap-1 text-sm">
              <span>
                <span className="font-mono font-semibold">{r.key}</span>
                {r.isPlaceholder ? <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs">placeholder</span> : null}
              </span>
              {r.description ? <span className="text-xs text-muted-foreground">{r.description}</span> : null}
              <textarea name="value" rows={typeof r.value === "object" ? 3 : 1} defaultValue={JSON.stringify(r.value)} className="rounded-xl border border-input bg-white p-2 font-mono text-sm" />
            </label>
          </ActionForm>
        ))}
      </Card>
    </section>
  );
}
