import type { LaneCard } from "../estimate";
import type { CargoType, Package, ShippingMethod } from "../types";

/** One shipment to price live. Packages are metric (cm, kg). */
export interface LiveQuoteRequest {
  origin: { country: string; city?: string };
  destination: { country: string; city?: string; region?: string };
  packages: Package[];
  cargoType: CargoType;
  /** YYYY-MM-DD */
  date: string;
}

export interface LiveRateAdapter {
  readonly name: string;
  quote(req: LiveQuoteRequest): Promise<LaneCard[]>;
}

/** Builds the lane card for a live quote: the price is for this exact shipment, valid today only. */
export function liveCard(input: {
  source: string;
  product?: string;
  name: string;
  forwarder: string;
  method: ShippingMethod;
  req: LiveQuoteRequest;
  priceMinor: number;
  currency: "USD" | "GHS";
  transitDaysMin: number;
  transitDaysMax: number;
}): LaneCard {
  return {
    id: `live:${input.source}:${input.product ?? input.method}`,
    version: 0,
    name: input.name,
    method: input.method,
    cargoType: input.req.cargoType,
    pricing: { type: "quote", priceMinor: input.priceMinor },
    surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 0, destinationFeeMinor: 0 },
    volumetricDivisor: null,
    minChargeMinor: 0,
    currency: input.currency,
    transitDaysMin: input.transitDaysMin,
    transitDaysMax: Math.max(input.transitDaysMin, input.transitDaysMax),
    originCountry: input.req.origin.country,
    originRegion: null,
    originCity: null,
    destCountry: input.req.destination.country,
    destCity: null,
    forwarder: input.forwarder,
    validFrom: input.req.date,
    validTo: input.req.date,
    isPlaceholder: false,
    live: { source: input.source, ...(input.product ? { product: input.product } : {}) },
  };
}

/** "123.45" or 123.45 in a currency's major unit → minor units; null if not a clean amount. */
export function majorToMinor(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
