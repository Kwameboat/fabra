import { applyBps, convertMinor, RATE_SCALE, rateToScaled } from "@/lib/fx/decimal";
import { regionOf } from "./countries";
import { priceFreight, totalActualKg, totalCbm } from "./engine";
import type { CargoType, FreightResult, Package, RateCard, ShippingMethod } from "./types";

/**
 * Global shipping estimate (§4.7), pure: lane matching, freight from the shared engine, insurance,
 * Ghana duty estimate, local delivery, GHS/USD conversion and a low–high range per method.
 */

/** A rate card with its lane, as stored in rate_cards. */
export interface LaneCard extends RateCard {
  name: string;
  originCountry: string | null;
  originRegion: string | null;
  originCity: string | null;
  destCountry: string;
  destCity: string | null;
  forwarder: string | null;
  validFrom: string;
  validTo: string | null;
  isPlaceholder: boolean;
  /** Set on quotes fetched live from a carrier API for this exact shipment; these beat rate cards. */
  live?: { source: string; product?: string };
}

export interface EstimateRequest {
  origin: { country: string; city?: string };
  destination: { country: string; city?: string; region?: string; delivery?: "pickup" | "door" };
  packages: Package[];
  cargoType: CargoType;
  /** Optional, needed for duty and insurance. */
  declaredValue?: { amountMinor: number; currency: "USD" | "GHS" };
  insurance?: boolean;
  /** Only these methods; empty/undefined = all that apply. */
  methods?: ShippingMethod[];
  /** duty_config item category; "default" when unknown. */
  itemCategory?: string;
}

export interface EstimateConfig {
  /** ± spread of the range, e.g. 1000 = ±10%. */
  spreadBps: number;
  /** LCL volume above which a full container is suggested. */
  fclSuggestCbm: number;
  /** Insurance as bps of the declared value (when asked for). */
  insuranceBps: number;
  /** USD → GHS mid rate (no FX margin: these are estimates, not charges). */
  usdGhs: string;
  /** Duty + taxes for the destination and item category; null = no config for this destination. */
  dutyBps: number | null;
  dutyVerified: boolean;
  /** Door delivery inside the destination country (GHS minor); 0 for pickup. */
  localDeliveryGhsMinor: number;
  /** YYYY-MM-DD: rate cards outside their validity window are skipped. */
  today: string;
}

export interface MethodEstimate {
  method: ShippingMethod;
  rateCardId: string;
  rateCardVersion: number;
  rateCardName: string;
  forwarder: string | null;
  isPlaceholder: boolean;
  validTo: string | null;
  /** How specific the matched lane is. */
  laneMatch: "city" | "country" | "region" | "rest_of_world";
  chargeable: FreightResult["chargeable"];
  transitDaysMin: number;
  transitDaysMax: number;
  minChargeApplied: boolean;
  /** GHS minor units. */
  breakdown: { freightMinor: number; surchargeMinor: number; feesMinor: number; insuranceMinor: number; dutyMinor: number; localDeliveryMinor: number };
  totalMinor: number;
  lowMinor: number;
  highMinor: number;
  usd: { totalMinor: number; lowMinor: number; highMinor: number };
  tags: ("cheapest" | "fastest")[];
}

export interface EstimateResult {
  methods: MethodEstimate[];
  actualKg: number;
  totalCbm: number;
  suggestFcl: boolean;
  /** included: duty in the totals; needs_value: config exists but no declared value; not_included: no config. */
  duty: "included" | "needs_value" | "not_included";
  dutyVerified: boolean;
  noRates: boolean;
}

export const IN_TO_CM = 2.54;
export const LB_TO_KG = 0.45359237;

/** Converts a package row entered in inches/lb to cm/kg (rounded to 0.1 cm / 1 g). */
export function toMetric(p: Package, units: { length: "cm" | "in"; weight: "kg" | "lb" }): Package {
  const len = (v: number) => (units.length === "in" ? Math.round(v * IN_TO_CM * 10) / 10 : v);
  const kg = units.weight === "lb" ? Math.round(p.weightKg * LB_TO_KG * 1000) / 1000 : p.weightKg;
  return { lengthCm: len(p.lengthCm), widthCm: len(p.widthCm), heightCm: len(p.heightCm), weightKg: kg, quantity: p.quantity };
}

const LANE_SCORE = { city: 4, country: 3, region: 2, rest_of_world: 1 } as const;

function laneMatch(card: LaneCard, origin: EstimateRequest["origin"]): MethodEstimate["laneMatch"] | null {
  const country = origin.country.toUpperCase();
  const city = origin.city?.trim().toLowerCase();
  if (card.originCountry) {
    if (card.originCountry.toUpperCase() !== country) return null;
    if (card.originCity) return city && card.originCity.trim().toLowerCase() === city ? "city" : null;
    return "country";
  }
  if (card.originRegion === "Rest of world") return "rest_of_world";
  if (card.originRegion && card.originRegion === regionOf(country)) return "region";
  return null;
}

/**
 * Best card per method: most specific origin (city → country → region → Rest of world), a card
 * for the exact cargo type before a general one, then destination city before country-wide.
 */
export function matchLanes(cards: LaneCard[], req: Pick<EstimateRequest, "origin" | "destination" | "cargoType">, today: string): Map<ShippingMethod, { card: LaneCard; match: MethodEstimate["laneMatch"] }> {
  const dest = req.destination.country.toUpperCase();
  const destCity = req.destination.city?.trim().toLowerCase();
  const best = new Map<ShippingMethod, { card: LaneCard; match: MethodEstimate["laneMatch"]; score: number }>();
  for (const card of cards) {
    if (card.destCountry.toUpperCase() !== dest) continue;
    if (card.destCity && card.destCity.trim().toLowerCase() !== destCity) continue;
    if (card.validFrom > today || (card.validTo && card.validTo < today)) continue;
    if (card.cargoType !== req.cargoType && card.cargoType !== "general") continue;
    const match = laneMatch(card, req.origin);
    if (!match) continue;
    const score = (card.live ? 1000 : 0) + LANE_SCORE[match] * 100 + (card.cargoType === req.cargoType ? 10 : 0) + (card.destCity ? 1 : 0);
    const current = best.get(card.method);
    if (!current || score > current.score) best.set(card.method, { card, match, score });
  }
  return new Map([...best].map(([m, { card, match }]) => [m, { card, match }]));
}

/** GHS minor → USD minor at the mid rate (rounded to the nearest cent). */
export function ghsToUsdMinor(ghsMinor: number, usdGhs: string): number {
  const scaled = rateToScaled(usdGhs);
  return Number((BigInt(ghsMinor) * RATE_SCALE * 2n + scaled) / (scaled * 2n));
}

/** Range rounded outwards to whole units (GH₵1 / US$1). */
export function spreadRange(totalMinor: number, spreadBps: number): { lowMinor: number; highMinor: number } {
  const delta = applyBps(totalMinor, spreadBps);
  return { lowMinor: Math.max(0, Math.floor((totalMinor - delta) / 100) * 100), highMinor: Math.ceil((totalMinor + delta) / 100) * 100 };
}

const FCL: ShippingMethod[] = ["sea_fcl_20", "sea_fcl_40"];

export function estimateShipping(req: EstimateRequest, cards: LaneCard[], config: EstimateConfig): EstimateResult {
  if (req.packages.length === 0) throw new Error("Add at least one package");
  const cbm = totalCbm(req.packages);
  const kg = totalActualKg(req.packages);
  const wanted = req.methods?.length ? new Set(req.methods) : null;
  const lanes = matchLanes(cards, req, config.today);

  const toGhs = (minor: number, currency: "USD" | "GHS") => (currency === "GHS" ? minor : convertMinor(minor, config.usdGhs));
  const declaredGhs = req.declaredValue && req.declaredValue.amountMinor > 0 ? toGhs(req.declaredValue.amountMinor, req.declaredValue.currency) : null;
  const dutyApplies = config.dutyBps !== null && declaredGhs !== null;

  const methods: MethodEstimate[] = [];
  for (const [method, { card, match }] of lanes) {
    if (wanted && !wanted.has(method)) continue;
    // Containers only make sense for big volumes, unless asked for.
    if (!wanted && FCL.includes(method) && cbm < config.fclSuggestCbm) continue;
    const f = priceFreight(card, req.packages, req.cargoType);
    const freightMinor = toGhs(f.baseMinor, card.currency);
    const surchargeMinor = toGhs(f.surchargeMinor, card.currency);
    const feesMinor = toGhs(f.feesMinor, card.currency);
    const insuranceMinor = req.insurance && declaredGhs ? applyBps(declaredGhs, config.insuranceBps) : 0;
    const freightTotal = freightMinor + surchargeMinor + feesMinor;
    // CIF-style: duty on goods value + freight + insurance.
    const dutyMinor = dutyApplies ? applyBps(declaredGhs! + freightTotal + insuranceMinor, config.dutyBps!) : 0;
    const localDeliveryMinor = config.localDeliveryGhsMinor;
    const totalMinor = freightTotal + insuranceMinor + dutyMinor + localDeliveryMinor;
    const range = spreadRange(totalMinor, config.spreadBps);
    methods.push({
      method,
      rateCardId: card.id,
      rateCardVersion: card.version,
      rateCardName: card.name,
      forwarder: card.forwarder,
      isPlaceholder: card.isPlaceholder,
      validTo: card.validTo,
      laneMatch: match,
      chargeable: f.chargeable,
      transitDaysMin: card.transitDaysMin,
      transitDaysMax: card.transitDaysMax,
      minChargeApplied: f.minChargeApplied,
      breakdown: { freightMinor, surchargeMinor, feesMinor, insuranceMinor, dutyMinor, localDeliveryMinor },
      totalMinor,
      ...range,
      usd: { totalMinor: ghsToUsdMinor(totalMinor, config.usdGhs), lowMinor: ghsToUsdMinor(range.lowMinor, config.usdGhs), highMinor: ghsToUsdMinor(range.highMinor, config.usdGhs) },
      tags: [],
    });
  }

  methods.sort((a, b) => a.totalMinor - b.totalMinor || a.transitDaysMax - b.transitDaysMax);
  if (methods.length > 1) {
    methods[0]!.tags.push("cheapest");
    const fastest = methods.reduce((f, m) => (m.transitDaysMax < f.transitDaysMax || (m.transitDaysMax === f.transitDaysMax && m.transitDaysMin < f.transitDaysMin) ? m : f));
    fastest.tags.push("fastest");
  }

  return {
    methods,
    actualKg: kg,
    totalCbm: Math.round(cbm * 1000) / 1000,
    suggestFcl: cbm > config.fclSuggestCbm,
    duty: dutyApplies ? "included" : config.dutyBps !== null ? "needs_value" : "not_included",
    dutyVerified: config.dutyVerified,
    noRates: methods.length === 0,
  };
}
