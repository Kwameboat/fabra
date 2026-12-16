import { ceilDiv } from "@/lib/fx/decimal";
import { roundUpTo } from "@/lib/money";
import type { PricingConfig } from "./types";

/** Ghana's 16 regions, for address forms and delivery fees. */
export const GH_REGIONS = [
  "Greater Accra",
  "Ashanti",
  "Central",
  "Eastern",
  "Western",
  "Western North",
  "Volta",
  "Oti",
  "Northern",
  "Savannah",
  "North East",
  "Upper East",
  "Upper West",
  "Bono",
  "Bono East",
  "Ahafo",
] as const;
export type GhRegion = (typeof GH_REGIONS)[number];

export interface CheckoutTotals {
  quoteTotalMinor: number;
  deliveryFeeMinor: number;
  /** Payment fee on the delivery fee (the quote already carries its own). */
  deliveryPaymentFeeMinor: number;
  totalMinor: number;
}

type FeeConfig = Pick<PricingConfig, "delivery_fee_minor_by_region" | "payment_fee_bps" | "payment_fee_mode" | "round_total_to_minor">;

export function deliveryFeeFor(region: string, config: Pick<PricingConfig, "delivery_fee_minor_by_region">): number {
  const table = config.delivery_fee_minor_by_region;
  return table[region] ?? table.default;
}

/**
 * Amount to charge at checkout: the quote total (already all-in for pickup) plus, for door
 * delivery, the regional fee grossed up for the payment fee and rounded up like quotes are.
 */
export function checkoutTotals(quoteTotalMinor: number, delivery: { method: "pickup" } | { method: "delivery"; region: string }, config: FeeConfig): CheckoutTotals {
  if (delivery.method === "pickup") {
    return { quoteTotalMinor, deliveryFeeMinor: 0, deliveryPaymentFeeMinor: 0, totalMinor: quoteTotalMinor };
  }
  const fee = deliveryFeeFor(delivery.region, config);
  const p = config.payment_fee_bps;
  const payFee = config.payment_fee_mode === "pass_on" && p > 0 && fee > 0 ? Number(ceilDiv(BigInt(fee) * BigInt(p), BigInt(10_000 - p))) : 0;
  const deliveryTotal = fee === 0 ? 0 : roundUpTo(fee + payFee, config.round_total_to_minor);
  return {
    quoteTotalMinor,
    deliveryFeeMinor: fee,
    deliveryPaymentFeeMinor: deliveryTotal - fee,
    totalMinor: quoteTotalMinor + deliveryTotal,
  };
}
