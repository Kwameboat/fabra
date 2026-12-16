import { field } from "@/components/admin/action-form";
import { REGIONS } from "@/lib/shipping/countries";
import type { RateCsvField } from "@/lib/shipping/rate-csv";
import { CARGO_TYPES, SHIPPING_METHODS } from "@/lib/shipping/types";

const L = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`grid gap-1 text-sm ${wide ? "w-full" : ""}`}>
    {label}
    {children}
  </label>
);

/** Rate card form fields, named like the CSV columns. */
export function RateCardFields({ r }: { r?: Partial<Record<RateCsvField, string>> }) {
  const v = (k: RateCsvField) => r?.[k] ?? "";
  return (
    <>
      <input type="hidden" name="id" value={v("id")} />
      <L label="Name" wide>
        <input name="name" required defaultValue={v("name")} className={field} />
      </L>
      <L label="Origin country (2 letters)">
        <input name="origin_country" defaultValue={v("origin_country")} maxLength={2} className={`${field} w-24 uppercase`} />
      </L>
      <L label="or region">
        <select name="origin_region" defaultValue={v("origin_region")} className={field}>
          <option value="">(none)</option>
          {REGIONS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </L>
      <L label="Origin city (optional)">
        <input name="origin_city" defaultValue={v("origin_city")} className={field} />
      </L>
      <L label="Destination country">
        <input name="dest_country" defaultValue={v("dest_country") || "GH"} maxLength={2} className={`${field} w-20 uppercase`} />
      </L>
      <L label="Destination city (optional)">
        <input name="dest_city" defaultValue={v("dest_city")} className={field} />
      </L>
      <L label="Method">
        <select name="method" defaultValue={v("method") || "air"} className={field}>
          {SHIPPING_METHODS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </L>
      <L label="Cargo type">
        <select name="cargo_type" defaultValue={v("cargo_type") || "general"} className={field}>
          {CARGO_TYPES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </L>
      <L label="Pricing">
        <select name="pricing_type" defaultValue={v("pricing_type") || "per_kg"} className={field}>
          <option value="per_kg">per kg (weight breaks)</option>
          <option value="per_cbm">per CBM (LCL)</option>
          <option value="per_container">per container (FCL)</option>
        </select>
      </L>
      <L label="Weight breaks (kg:rate;…)">
        <input name="weight_breaks" defaultValue={v("weight_breaks")} placeholder="0:10.00;21:9.00;46:8.00" className={field} />
      </L>
      <L label="Round up to (kg)">
        <input name="rounding_kg" defaultValue={v("rounding_kg") || "0.5"} className={`${field} w-20`} />
      </L>
      <L label="Rate per CBM">
        <input name="rate_per_cbm" defaultValue={v("rate_per_cbm")} className={`${field} w-28`} />
      </L>
      <L label="Min CBM">
        <input name="min_cbm" defaultValue={v("min_cbm")} className={`${field} w-20`} />
      </L>
      <L label="Container price">
        <input name="container_price" defaultValue={v("container_price")} className={`${field} w-28`} />
      </L>
      <L label="Minimum charge">
        <input name="min_charge" defaultValue={v("min_charge")} className={`${field} w-28`} />
      </L>
      <L label="Currency">
        <select name="currency" defaultValue={v("currency") || "USD"} className={field}>
          <option>USD</option>
          <option>GHS</option>
        </select>
      </L>
      <L label="Fuel %">
        <input name="fuel_pct" defaultValue={v("fuel_pct")} className={`${field} w-20`} />
      </L>
      <L label="Peak %">
        <input name="peak_pct" defaultValue={v("peak_pct")} className={`${field} w-20`} />
      </L>
      <L label="Special cargo %">
        <input name="special_cargo_pct" defaultValue={v("special_cargo_pct")} className={`${field} w-20`} />
      </L>
      <L label="Origin pickup fee">
        <input name="origin_fee" defaultValue={v("origin_fee")} className={`${field} w-24`} />
      </L>
      <L label="Destination handling fee">
        <input name="destination_fee" defaultValue={v("destination_fee")} className={`${field} w-24`} />
      </L>
      <L label="Volumetric divisor">
        <input name="volumetric_divisor" defaultValue={v("volumetric_divisor")} placeholder="6000 air, 5000 express" className={`${field} w-28`} />
      </L>
      <L label="Transit days min">
        <input name="transit_days_min" required defaultValue={v("transit_days_min")} className={`${field} w-20`} />
      </L>
      <L label="max">
        <input name="transit_days_max" required defaultValue={v("transit_days_max")} className={`${field} w-20`} />
      </L>
      <L label="Forwarder">
        <input name="forwarder" defaultValue={v("forwarder")} className={field} />
      </L>
      <L label="Valid from">
        <input name="valid_from" type="date" required defaultValue={v("valid_from")} className={field} />
      </L>
      <L label="Valid to">
        <input name="valid_to" type="date" defaultValue={v("valid_to")} className={field} />
      </L>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={(v("active") || "true") === "true"} className="size-4" /> Active
      </label>
    </>
  );
}
