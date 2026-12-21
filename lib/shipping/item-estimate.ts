import { convertMinor } from "@/lib/fx/decimal";
import { priceFreight } from "./engine";
import type { Package, RateCard } from "./types";

/**
 * China → Ghana freight for a product, the same maths as quotes (lib/pricing/engine.ts) but for
 * freight alone. Pure and serialisable, so product pages can update the estimate as the customer
 * changes the quantity.
 */
export interface ItemShippingParams {
  air: RateCard | null;
  sea: RateCard | null;
  /** USD → GHS rate (rate cards are usually in USD). */
  usdGhs: string;
  /** Volume estimate for sea freight (m³ per kg). */
  cbmPerKg: number;
}

export interface MethodFreight {
  method: "air" | "sea";
  /** GHS minor units. */
  totalMinor: number;
  transitDays: { min: number; max: number };
}

function packages(method: "air" | "sea", kgPerUnit: number, quantity: number, cbmPerKg: number): Package[] {
  if (method === "sea") {
    const side = Math.cbrt(kgPerUnit * cbmPerKg) * 100;
    return [{ lengthCm: side, widthCm: side, heightCm: side, weightKg: kgPerUnit, quantity }];
  }
  return [{ lengthCm: 0, widthCm: 0, heightCm: 0, weightKg: kgPerUnit, quantity }];
}

const toGhs = (card: RateCard, minor: number, usdGhs: string) => (card.currency === "GHS" ? minor : convertMinor(minor, usdGhs, 0));

/** Air and sea freight to Ghana for `quantity` pieces of `kgPerUnit` each (methods without a rate card are left out). */
export function itemFreight(params: ItemShippingParams, kgPerUnit: number, quantity: number): MethodFreight[] {
  const out: MethodFreight[] = [];
  for (const method of ["air", "sea"] as const) {
    const card = params[method];
    if (!card || quantity < 1 || !(kgPerUnit > 0)) continue;
    const f = priceFreight(card, packages(method, kgPerUnit, quantity, params.cbmPerKg), "general");
    out.push({ method, totalMinor: toGhs(card, f.totalMinor, params.usdGhs), transitDays: { min: card.transitDaysMin, max: card.transitDaysMax } });
  }
  return out;
}

/**
 * Air freight per piece when it shares a parcel with other goods (the usual case: orders are
 * consolidated), i.e. weight × the base per-kg rate plus fuel/peak surcharges, without the
 * minimum charge. Null without an air per-kg rate card.
 */
export function airFreightPerPieceMinor(params: ItemShippingParams, kgPerUnit: number): number | null {
  const card = params.air;
  if (!card || card.pricing.type !== "per_kg" || !(kgPerUnit > 0)) return null;
  const rate = [...card.pricing.breaks].sort((a, b) => a.minKg - b.minKg)[0]?.ratePerKgMinor;
  if (rate === undefined) return null;
  const bps = 10_000 + card.surcharges.fuelBps + card.surcharges.peakBps;
  const minor = Math.ceil((Math.round(kgPerUnit * 1000) * rate * bps) / (1000 * 10_000));
  return toGhs(card, minor, params.usdGhs);
}
