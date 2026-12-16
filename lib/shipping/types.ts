import { z } from "zod";

export const SHIPPING_METHODS = ["express", "air", "sea_lcl", "sea_fcl_20", "sea_fcl_40"] as const;
export type ShippingMethod = (typeof SHIPPING_METHODS)[number];

export const CARGO_TYPES = ["general", "batteries", "liquids", "food", "documents", "fragile", "high_value"] as const;
export type CargoType = (typeof CARGO_TYPES)[number];

const minor = z.number().int().nonnegative();

/** Price structure stored in rate_cards.pricing (amounts in the card's currency, minor units). */
export const rateCardPricingSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("per_kg"),
    /** Weight breaks; the break with the highest minKg <= chargeable weight sets the rate for all kg. */
    breaks: z.array(z.object({ minKg: z.number().nonnegative(), ratePerKgMinor: minor })).min(1),
    /** Chargeable weight is rounded up to this step (e.g. 0.5 kg). */
    roundingKg: z.number().positive().default(0.5),
  }),
  z.object({
    type: z.literal("per_cbm"),
    ratePerCbmMinor: minor,
    minCbm: z.number().nonnegative().default(1),
  }),
  z.object({
    type: z.literal("per_container"),
    priceMinor: minor,
  }),
  /** A live carrier quote for one specific shipment (never stored as a rate card). */
  z.object({
    type: z.literal("quote"),
    priceMinor: minor,
  }),
]);
export type RateCardPricing = z.infer<typeof rateCardPricingSchema>;

export const surchargesSchema = z.object({
  fuelBps: z.number().int().nonnegative().default(0),
  peakBps: z.number().int().nonnegative().default(0),
  /** Applied when cargo type is not "general"/"documents". */
  specialCargoBps: z.number().int().nonnegative().default(0),
  originFeeMinor: minor.default(0),
  destinationFeeMinor: minor.default(0),
});
export type Surcharges = z.infer<typeof surchargesSchema>;

export interface RateCard {
  id: string;
  version: number;
  method: ShippingMethod;
  cargoType: CargoType;
  pricing: RateCardPricing;
  surcharges: Surcharges;
  /** cm³ per kg; air default 6000, express default 5000. */
  volumetricDivisor: number | null;
  minChargeMinor: number;
  currency: "USD" | "GHS";
  transitDaysMin: number;
  transitDaysMax: number;
}

export interface Package {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  quantity: number;
}

export interface FreightResult {
  currency: RateCard["currency"];
  /** What was charged for: kg (air/express), freight units = max(CBM, tonnes) (LCL), or containers. */
  chargeable: { unit: "kg" | "cbm" | "container" | "shipment"; value: number };
  baseMinor: number;
  surchargeMinor: number;
  feesMinor: number;
  totalMinor: number;
  minChargeApplied: boolean;
}
