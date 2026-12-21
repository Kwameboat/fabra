import { z } from "zod";
import type { FxRates } from "@/lib/fx/types";
import type { RateCard } from "@/lib/shipping/types";

/** Pricing config values (from the pricing_config table). Percentages in bps, money in minor units. */
export const pricingConfigSchema = z.object({
  quote_validity_hours: z.number().int().positive(),
  fx_margin_bps: z.number().int().nonnegative(),
  service_fee_bps: z.number().int().nonnegative(),
  min_service_fee_minor: z.number().int().nonnegative(),
  china_delivery_default_cny_minor: z.number().int().nonnegative(),
  payment_fee_bps: z.number().int().nonnegative().max(9_999),
  payment_fee_mode: z.enum(["pass_on", "absorb"]),
  round_total_to_minor: z.number().int().positive(),
  min_order_value_minor: z.number().int().nonnegative(),
  weight_tolerance_bps: z.number().int().nonnegative(),
  default_weight_kg_by_category: z.record(z.string(), z.number().positive()),
  /** Volume estimate when dimensions are unknown (sea freight), e.g. 0.005 m³ per kg. */
  default_cbm_per_kg: z.number().positive(),
  /** Door delivery inside Ghana, by region (GHS minor). `default` covers regions not listed. */
  delivery_fee_minor_by_region: z.object({ default: z.number().int().nonnegative() }).catchall(z.number().int().nonnegative()),
  /** Shipping estimator (§4.7). Optional so older databases keep working; defaults in lib/shipping/service. */
  estimator: z
    .object({
      spread_bps: z.number().int().min(0).max(5000),
      fcl_suggest_cbm: z.number().positive(),
      insurance_bps: z.number().int().nonnegative().max(10_000),
    })
    .optional(),
});
export type PricingConfig = z.infer<typeof pricingConfigSchema>;

export type PurchaseMethod = "air" | "sea";

export interface PricingItemInput {
  key: string;
  /** Unit price in CNY fen after tier pricing. */
  unitPriceFen: number;
  quantity: number;
  /** Per unit; null = unknown (category default used and marked estimated). */
  weightKgPerUnit: number | null;
  /** Typical weight for this kind of product when the listing has none (still marked estimated); before the category default. */
  typicalWeightKg?: number | null;
  category: string;
  /** Seller id/name: China domestic delivery is charged once per seller. */
  sellerKey: string;
}

export interface PricingInput {
  items: PricingItemInput[];
  method: PurchaseMethod;
  config: PricingConfig;
  fx: FxRates;
  /** China -> Ghana rate card for the method (per_kg for air, per_cbm for sea). */
  rateCard: RateCard;
  /** Any item with batteries/liquids: air freight gets the rate card's special-cargo surcharge. */
  specialGoods?: boolean;
  /** Total duty+tax bps by item category (sum of duty_config components); "default" required. */
  dutyBpsByCategory: Record<string, number>;
}

export type QuoteLineCode = "goods" | "china_delivery" | "service_fee" | "freight" | "duty" | "payment_fee" | "rounding";

export interface QuoteLine {
  code: QuoteLineCode;
  label: string;
  /** GHS pesewas */
  amountMinor: number;
  estimated: boolean;
  note?: string;
}

export interface PricedItem {
  key: string;
  unitPriceFen: number;
  quantity: number;
  lineTotalFen: number;
  weightKgPerUnit: number;
  weightEstimated: boolean;
}

export interface QuoteBreakdown {
  currency: "GHS";
  lines: QuoteLine[];
  items: PricedItem[];
  goodsMinor: number;
  serviceFeeMinor: number;
  freightMinor: number;
  dutyMinor: number;
  subtotalMinor: number;
  paymentFeeMinor: number;
  totalMinor: number;
  weightEstimated: boolean;
  chargeable: { unit: "kg" | "cbm" | "container" | "shipment"; value: number };
  transitDays: { min: number; max: number };
}
