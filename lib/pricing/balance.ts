import { ceilDiv, convertMinor } from "@/lib/fx/decimal";
import { roundUpTo } from "@/lib/money";
import { priceFreight } from "@/lib/shipping/engine";
import type { Package, RateCard } from "@/lib/shipping/types";
import type { PricingConfig, PurchaseMethod } from "./types";

export interface FreightBalanceInput {
  card: RateCard;
  method: PurchaseMethod;
  specialGoods: boolean;
  /** Freight line on the customer's quote (GHS minor). */
  quotedFreightMinor: number;
  /** Chargeable kg (air) or freight units (sea) the quote assumed. */
  quotedChargeable: number;
  /** Measured at the China warehouse. Sea needs a volume; air uses weight only (no box sizes). */
  actual: { weightKg: number; volumeCbm: number | null };
  /** USD→GHS rate the quote used, so only the weight difference is charged, not FX moves. */
  usdGhs: string;
  config: Pick<PricingConfig, "weight_tolerance_bps" | "payment_fee_bps" | "payment_fee_mode" | "round_total_to_minor" | "default_cbm_per_kg">;
}

export interface FreightBalance {
  actualChargeable: number;
  actualFreightMinor: number;
  withinTolerance: boolean;
  /** Extra to collect (incl. payment fee, rounded up to GH₵1); 0 when within tolerance or cheaper. */
  balanceMinor: number;
}

/**
 * Re-prices freight with the measured weight/volume using the same rate card and FX rate as the
 * quote. Within the tolerance (weight_tolerance_bps over the quoted chargeable amount) we absorb the
 * difference; above it the customer pays the full freight difference. We never refund automatically
 * when it's lighter (estimates include packaging; refunds are a staff decision in M7).
 */
export function freightBalance(input: FreightBalanceInput): FreightBalance {
  const { actual, card, config } = input;
  if (!(actual.weightKg > 0)) throw new Error("Actual weight must be positive");
  let pkg: Package;
  if (input.method === "sea") {
    const cbm = actual.volumeCbm && actual.volumeCbm > 0 ? actual.volumeCbm : actual.weightKg * config.default_cbm_per_kg;
    const side = Math.cbrt(cbm) * 100;
    pkg = { lengthCm: side, widthCm: side, heightCm: side, weightKg: actual.weightKg, quantity: 1 };
  } else {
    pkg = { lengthCm: 0, widthCm: 0, heightCm: 0, weightKg: actual.weightKg, quantity: 1 };
  }
  const freight = priceFreight(card, [pkg], input.specialGoods ? "batteries" : "general");
  const actualFreightMinor = card.currency === "GHS" ? freight.totalMinor : convertMinor(freight.totalMinor, input.usdGhs, 0);
  const actualChargeable = freight.chargeable.value;
  // Air: compare the scale weight (before rounding up to the next 0.5 kg); sea: freight units.
  const measured = input.method === "air" ? actual.weightKg : actualChargeable;
  const withinTolerance = measured * 10_000 <= input.quotedChargeable * (10_000 + config.weight_tolerance_bps) + 1e-9;
  const diff = actualFreightMinor - input.quotedFreightMinor;
  if (withinTolerance || diff <= 0) return { actualChargeable, actualFreightMinor, withinTolerance, balanceMinor: 0 };

  const p = config.payment_fee_bps;
  const fee = config.payment_fee_mode === "pass_on" && p > 0 ? Number(ceilDiv(BigInt(diff) * BigInt(p), BigInt(10_000 - p))) : 0;
  return { actualChargeable, actualFreightMinor, withinTolerance, balanceMinor: roundUpTo(diff + fee, config.round_total_to_minor) };
}
