import { applyBps, ceilDiv } from "@/lib/fx/decimal";
import type { CargoType, FreightResult, Package, RateCard, ShippingMethod } from "./types";

/**
 * Pure shipping maths shared by China purchase quotes (§4.2) and the global estimator (§4.7).
 * Weights are handled in grams and volumes in cm³ internally to avoid float drift.
 */

export const DEFAULT_DIVISOR: Partial<Record<ShippingMethod, number>> = { air: 6000, express: 5000 };

const grams = (kg: number) => Math.round(kg * 1000);

export function volumetricWeightKg(pkg: Pick<Package, "lengthCm" | "widthCm" | "heightCm">, divisor: number): number {
  if (divisor <= 0) throw new Error("divisor must be positive");
  return (pkg.lengthCm * pkg.widthCm * pkg.heightCm) / divisor;
}

export function totalActualKg(packages: Package[]): number {
  return packages.reduce((s, p) => s + grams(p.weightKg) * p.quantity, 0) / 1000;
}

export function totalCbm(packages: Package[]): number {
  return packages.reduce((s, p) => s + p.lengthCm * p.widthCm * p.heightCm * p.quantity, 0) / 1_000_000;
}

/** Air/express: max(actual, volumetric), rounded up to `roundingKg`. */
export function chargeableWeightKg(packages: Package[], divisor: number, roundingKg = 0.5): number {
  const actual = totalActualKg(packages);
  const volumetric = packages.reduce((s, p) => s + volumetricWeightKg(p, divisor) * p.quantity, 0);
  return roundUpKg(Math.max(actual, volumetric), roundingKg);
}

export function roundUpKg(kg: number, step: number): number {
  const stepG = grams(step);
  if (stepG <= 0) throw new Error("rounding step must be positive");
  return (Math.ceil(Math.round(kg * 1000) / stepG) * stepG) / 1000;
}

/** Sea LCL weight/measure rule: max(CBM, tonnes), at least the card minimum. */
export function seaFreightUnits(packages: Package[], minCbm: number): number {
  const units = Math.max(totalCbm(packages), totalActualKg(packages) / 1000, minCbm);
  return Math.ceil(units * 1000) / 1000;
}

const SPECIAL_CARGO: CargoType[] = ["batteries", "liquids", "food", "fragile", "high_value"];

/** Prices one rate card for a set of packages. */
export function priceFreight(card: RateCard, packages: Package[], cargoType: CargoType = card.cargoType): FreightResult {
  if (packages.length === 0) throw new Error("At least one package is required");
  let baseMinor: number;
  let chargeable: FreightResult["chargeable"];

  switch (card.pricing.type) {
    case "per_kg": {
      const divisor = card.volumetricDivisor ?? DEFAULT_DIVISOR[card.method] ?? 6000;
      const kg = chargeableWeightKg(packages, divisor, card.pricing.roundingKg);
      const breaks = [...card.pricing.breaks].sort((a, b) => a.minKg - b.minKg);
      const rate = (breaks.filter((b) => kg >= b.minKg).at(-1) ?? breaks[0]!).ratePerKgMinor;
      baseMinor = Number(ceilDiv(BigInt(grams(kg)) * BigInt(rate), 1000n));
      chargeable = { unit: "kg", value: kg };
      break;
    }
    case "per_cbm": {
      const units = seaFreightUnits(packages, card.pricing.minCbm);
      baseMinor = Number(ceilDiv(BigInt(Math.round(units * 1000)) * BigInt(card.pricing.ratePerCbmMinor), 1000n));
      chargeable = { unit: "cbm", value: units };
      break;
    }
    case "per_container": {
      baseMinor = card.pricing.priceMinor;
      chargeable = { unit: "container", value: 1 };
      break;
    }
    case "quote": {
      baseMinor = card.pricing.priceMinor;
      chargeable = { unit: "shipment", value: 1 };
      break;
    }
  }

  const minChargeApplied = baseMinor < card.minChargeMinor;
  if (minChargeApplied) baseMinor = card.minChargeMinor;

  const s = card.surcharges;
  const surchargeBps = s.fuelBps + s.peakBps + (SPECIAL_CARGO.includes(cargoType) ? s.specialCargoBps : 0);
  const surchargeMinor = applyBps(baseMinor, surchargeBps);
  const feesMinor = s.originFeeMinor + s.destinationFeeMinor;

  return {
    currency: card.currency,
    chargeable,
    baseMinor,
    surchargeMinor,
    feesMinor,
    totalMinor: baseMinor + surchargeMinor + feesMinor,
    minChargeApplied,
  };
}
