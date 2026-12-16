"use client";

import { Minus, Plus } from "lucide-react";
import { useActionState, useState } from "react";
import { estimateAction, type EstimateState } from "@/app/(app)/ship/actions";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export interface PresetOption {
  slug: string;
  name: string;
  icon: string | null;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

interface Row {
  key: number;
  preset?: string;
  label: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  weightKg: string;
  quantity: string;
}

const CARGO = [
  ["general", "General goods"],
  ["batteries", "Electronics with batteries"],
  ["liquids", "Liquids or cosmetics"],
  ["food", "Food items"],
  ["documents", "Documents"],
  ["fragile", "Fragile"],
  ["high_value", "High value"],
] as const;

const METHODS = [
  ["express", "Express courier"],
  ["air", "Air freight"],
  ["sea_lcl", "Sea, shared container"],
  ["sea_fcl_20", "Sea, full 20ft container"],
  ["sea_fcl_40", "Sea, full 40ft container"],
] as const;

const field = "h-12 w-full rounded-md border border-input bg-white px-3 text-base";
let nextKey = 1;
const emptyRow = (): Row => ({ key: nextKey++, label: "Box", lengthCm: "", widthCm: "", heightCm: "", weightKg: "", quantity: "1" });

export function EstimatorForm({
  countries,
  regions,
  presets,
  defaultOrigin = "",
}: {
  countries: { code: string; name: string }[];
  regions: readonly string[];
  presets: PresetOption[];
  defaultOrigin?: string;
}) {
  const [state, action, pending] = useActionState<EstimateState, FormData>(estimateAction, {});
  const [origin, setOrigin] = useState(defaultOrigin);
  const [originCity, setOriginCity] = useState("");
  const [dest, setDest] = useState("GH");
  const [destCity, setDestCity] = useState("");
  const [region, setRegion] = useState("Greater Accra");
  const [delivery, setDelivery] = useState<"pickup" | "door">("pickup");
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [lengthUnit, setLengthUnit] = useState<"cm" | "in">("cm");
  const [weightUnit, setWeightUnit] = useState<"kg" | "lb">("kg");
  const [description, setDescription] = useState("");
  const [cargoType, setCargoType] = useState("general");
  const [declared, setDeclared] = useState("");
  const [declaredCurrency, setDeclaredCurrency] = useState<"USD" | "GHS">("USD");
  const [insurance, setInsurance] = useState(false);
  const [methods, setMethods] = useState<string[]>([]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addPreset = (p: PresetOption) => {
    const conv = (cm: number) => String(lengthUnit === "in" ? Math.round((cm / 2.54) * 10) / 10 : cm);
    const row: Row = { key: nextKey++, preset: p.slug, label: p.name, lengthCm: conv(p.lengthCm), widthCm: conv(p.widthCm), heightCm: conv(p.heightCm), weightKg: String(weightUnit === "lb" ? Math.round((p.weightKg / 0.45359237) * 10) / 10 : p.weightKg), quantity: "1" };
    setRows((rs) => (rs.length === 1 && !rs[0]!.lengthCm && !rs[0]!.weightKg ? [row] : [...rs, row]));
  };

  const payload = JSON.stringify({
    origin: { country: origin, city: originCity || undefined },
    destination: dest === "GH" ? { country: dest, region, delivery } : { country: dest, city: destCity || undefined },
    packages: rows.map((r) => ({ lengthCm: r.lengthCm, widthCm: r.widthCm, heightCm: r.heightCm, weightKg: r.weightKg, quantity: r.quantity || "1", preset: r.preset })),
    units: { length: lengthUnit, weight: weightUnit },
    cargoType,
    description: description || undefined,
    declaredValue: declared ? { amount: declared, currency: declaredCurrency } : undefined,
    insurance,
    methods: methods.length ? methods : undefined,
  });

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="payload" value={payload} />

      <Card className="space-y-3">
        <CardTitle>1. From</CardTitle>
        <label className="block space-y-1">
          <span className="text-sm font-medium">From country</span>
          <select className={field} value={origin} onChange={(e) => setOrigin(e.target.value)} required>
            <option value="">Choose a country</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">City or port (optional)</span>
          <Input value={originCity} onChange={(e) => setOriginCity(e.target.value)} placeholder="e.g. Guangzhou, London, Dubai" />
        </label>
      </Card>

      <Card className="space-y-3">
        <CardTitle>2. To</CardTitle>
        <label className="block space-y-1">
          <span className="text-sm font-medium">To country</span>
          <select className={field} value={dest} onChange={(e) => setDest(e.target.value)}>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {dest === "GH" ? (
          <>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Region</span>
              <select className={field} value={region} onChange={(e) => setRegion(e.target.value)}>
                {regions.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <fieldset className="flex gap-4">
              <legend className="mb-1 text-sm font-medium">Collect or deliver?</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="delivery" checked={delivery === "pickup"} onChange={() => setDelivery("pickup")} /> Pickup point
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="delivery" checked={delivery === "door"} onChange={() => setDelivery("door")} /> Door delivery
              </label>
            </fieldset>
          </>
        ) : (
          <label className="block space-y-1">
            <span className="text-sm font-medium">City (optional)</span>
            <Input value={destCity} onChange={(e) => setDestCity(e.target.value)} />
          </label>
        )}
      </Card>

      <Card className="space-y-3">
        <CardTitle>3. What are you sending?</CardTitle>
        <div className="flex flex-wrap gap-2" aria-label="Common items">
          {presets.map((p) => (
            <button key={p.slug} type="button" onClick={() => addPreset(p)} className="flex min-h-11 items-center gap-1 rounded-full border border-input bg-white px-3 text-sm font-medium hover:border-ink">
              <span aria-hidden>{p.icon}</span> {p.name}
            </button>
          ))}
        </div>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2">
            Sizes in
            <select className="h-11 rounded-md border border-input bg-white px-2" value={lengthUnit} onChange={(e) => setLengthUnit(e.target.value as "cm" | "in")} aria-label="Size unit">
              <option value="cm">cm</option>
              <option value="in">inches</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            Weight in
            <select className="h-11 rounded-md border border-input bg-white px-2" value={weightUnit} onChange={(e) => setWeightUnit(e.target.value as "kg" | "lb")} aria-label="Weight unit">
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </select>
          </label>
        </div>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="space-y-2 rounded-md border p-3" data-testid="package-row">
              <div className="flex items-center justify-between">
                <span className="font-medium">
                  {i + 1}. {r.label}
                </span>
                {rows.length > 1 ? (
                  <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="flex min-h-11 items-center gap-1 text-sm underline" aria-label={`Remove item ${i + 1}`}>
                    <Minus className="size-4" aria-hidden /> Remove
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(["lengthCm", "widthCm", "heightCm"] as const).map((k, j) => (
                  <label key={k} className="space-y-1 text-sm">
                    <span>{["Length", "Width", "Height"][j]}</span>
                    <Input inputMode="decimal" value={r[k]} onChange={(e) => update(r.key, { [k]: e.target.value })} aria-label={`Item ${i + 1} ${["length", "width", "height"][j]} (${lengthUnit})`} required />
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-sm">
                  <span>Weight ({weightUnit})</span>
                  <Input inputMode="decimal" value={r.weightKg} onChange={(e) => update(r.key, { weightKg: e.target.value })} aria-label={`Item ${i + 1} weight (${weightUnit})`} required />
                </label>
                <label className="space-y-1 text-sm">
                  <span>How many</span>
                  <Input inputMode="numeric" value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} aria-label={`Item ${i + 1} quantity`} />
                </label>
              </div>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
          <Plus aria-hidden /> Add a box
        </Button>
        <label className="block space-y-1">
          <span className="text-sm font-medium">What&apos;s inside? (optional)</span>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. used clothes and shoes" maxLength={300} />
        </label>
      </Card>

      <Card className="space-y-3">
        <CardTitle>4. How</CardTitle>
        <p className="text-sm text-muted-foreground">We show every way we can ship it, cheapest first. Open the options to choose methods or add the value for a duty estimate.</p>
        <details className="space-y-3">
          <summary className="min-h-11 cursor-pointer py-2 font-medium">More options</summary>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Type of goods</span>
            <select className={field} value={cargoType} onChange={(e) => setCargoType(e.target.value)}>
              {CARGO.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="space-y-1">
              <span className="text-sm font-medium">Value of the goods (for duty and insurance)</span>
              <Input inputMode="decimal" value={declared} onChange={(e) => setDeclared(e.target.value)} placeholder="e.g. 500" />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Currency</span>
              <select className={field} value={declaredCurrency} onChange={(e) => setDeclaredCurrency(e.target.value as "USD" | "GHS")}>
                <option value="USD">USD</option>
                <option value="GHS">GHS</option>
              </select>
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} /> Add insurance
          </label>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Only show these methods</legend>
            {METHODS.map(([v, l]) => (
              <label key={v} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={methods.includes(v)} onChange={(e) => setMethods((m) => (e.target.checked ? [...m, v] : m.filter((x) => x !== v)))} /> {l}
              </label>
            ))}
          </fieldset>
        </details>
      </Card>

      {state.error ? (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Working it out…" : "Get my estimate"}
      </Button>
    </form>
  );
}
