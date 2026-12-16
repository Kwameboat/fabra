import type { PricingConfig } from "@/lib/pricing/types";
import type { RateCard } from "@/lib/shipping/types";

export const CONFIG: PricingConfig = {
  quote_validity_hours: 24,
  fx_margin_bps: 300,
  service_fee_bps: 800,
  min_service_fee_minor: 3000,
  china_delivery_default_cny_minor: 1000,
  payment_fee_bps: 195,
  payment_fee_mode: "pass_on",
  round_total_to_minor: 100,
  min_order_value_minor: 20000,
  weight_tolerance_bps: 1000,
  default_weight_kg_by_category: { default: 0.5, clothing: 0.4 },
  default_cbm_per_kg: 0.005,
  delivery_fee_minor_by_region: { default: 6000, "Greater Accra": 3000, Ashanti: 4500 },
};

export const FX = { CNY_GHS: "2.05", USD_GHS: "14.8" };

export const AIR_CARD: RateCard = {
  id: "air-cn-gh",
  version: 1,
  method: "air",
  cargoType: "general",
  pricing: { type: "per_kg", breaks: [{ minKg: 0, ratePerKgMinor: 1200 }, { minKg: 21, ratePerKgMinor: 1000 }, { minKg: 46, ratePerKgMinor: 900 }], roundingKg: 0.5 },
  surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 0, destinationFeeMinor: 0 },
  volumetricDivisor: 6000,
  minChargeMinor: 0,
  currency: "USD",
  transitDaysMin: 7,
  transitDaysMax: 14,
};

export const SEA_CARD: RateCard = {
  id: "sea-cn-gh",
  version: 1,
  method: "sea_lcl",
  cargoType: "general",
  pricing: { type: "per_cbm", ratePerCbmMinor: 25000, minCbm: 0.1 },
  surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 0, destinationFeeMinor: 0 },
  volumetricDivisor: null,
  minChargeMinor: 0,
  currency: "USD",
  transitDaysMin: 45,
  transitDaysMax: 60,
};

export const DUTY = { default: 1000, clothing: 2000 };
