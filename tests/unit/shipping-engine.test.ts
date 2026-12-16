import { describe, expect, it } from "vitest";
import {
  chargeableWeightKg,
  priceFreight,
  roundUpKg,
  seaFreightUnits,
  totalActualKg,
  totalCbm,
  volumetricWeightKg,
} from "@/lib/shipping/engine";
import type { Package, RateCard } from "@/lib/shipping/types";
import { AIR_CARD, SEA_CARD } from "../fixtures/pricing";

const box = (l: number, w: number, h: number, kg: number, quantity = 1): Package => ({ lengthCm: l, widthCm: w, heightCm: h, weightKg: kg, quantity });

describe("weights and volumes", () => {
  it("volumetric weight = L×W×H / divisor", () => {
    expect(volumetricWeightKg(box(60, 40, 40, 1), 6000)).toBe(16);
    expect(volumetricWeightKg(box(60, 40, 40, 1), 5000)).toBe(19.2);
    expect(() => volumetricWeightKg(box(1, 1, 1, 1), 0)).toThrow();
  });

  it("chargeable weight is the larger of actual and volumetric, rounded up", () => {
    expect(chargeableWeightKg([box(60, 40, 40, 5)], 6000)).toBe(16); // volumetric wins
    expect(chargeableWeightKg([box(10, 10, 10, 7.2)], 6000)).toBe(7.5); // actual wins, rounded
    expect(chargeableWeightKg([box(60, 40, 40, 5, 2)], 6000)).toBe(32); // quantity counts
  });

  it("sums actual weight and CBM across packages without float drift", () => {
    expect(totalActualKg([box(1, 1, 1, 0.1, 3), box(1, 1, 1, 0.2)])).toBe(0.5);
    expect(totalCbm([box(100, 100, 100, 1, 2), box(50, 50, 50, 1)])).toBe(2.125);
  });

  it("rounds kg up to a step", () => {
    expect(roundUpKg(0.44, 0.5)).toBe(0.5);
    expect(roundUpKg(1, 0.5)).toBe(1);
    expect(roundUpKg(1.01, 0.1)).toBe(1.1);
    expect(() => roundUpKg(1, 0)).toThrow();
  });

  it("sea W/M: max(CBM, tonnes, minimum)", () => {
    expect(seaFreightUnits([box(100, 100, 100, 300)], 1)).toBe(1); // 1 CBM vs 0.3 t
    expect(seaFreightUnits([box(100, 100, 100, 1500)], 1)).toBe(1.5); // heavy: tonnes win
    expect(seaFreightUnits([box(50, 50, 50, 10)], 1)).toBe(1); // minimum
  });
});

describe("priceFreight", () => {
  it("applies the weight break for the chargeable weight", () => {
    expect(priceFreight(AIR_CARD, [box(10, 10, 10, 20)]).baseMinor).toBe(24000);
    expect(priceFreight(AIR_CARD, [box(10, 10, 10, 21)]).baseMinor).toBe(21000);
    expect(priceFreight(AIR_CARD, [box(10, 10, 10, 50)]).baseMinor).toBe(45000);
  });

  it("uses the first break when below every minimum", () => {
    const card: RateCard = { ...AIR_CARD, pricing: { type: "per_kg", breaks: [{ minKg: 5, ratePerKgMinor: 800 }], roundingKg: 0.5 } };
    expect(priceFreight(card, [box(1, 1, 1, 1)]).baseMinor).toBe(800);
  });

  it("uses the method's default divisor when the card has none", () => {
    const express: RateCard = { ...AIR_CARD, method: "express", volumetricDivisor: null };
    expect(priceFreight(express, [box(60, 40, 40, 1)]).chargeable.value).toBe(19.5); // 19.2 -> 19.5
  });

  it("applies minimum charge, surcharges and fees", () => {
    const card: RateCard = {
      ...AIR_CARD,
      minChargeMinor: 5000,
      surcharges: { fuelBps: 1000, peakBps: 500, specialCargoBps: 2000, originFeeMinor: 300, destinationFeeMinor: 700 },
    };
    const general = priceFreight(card, [box(1, 1, 1, 1)], "general");
    expect(general).toMatchObject({ baseMinor: 5000, minChargeApplied: true, surchargeMinor: 750, feesMinor: 1000, totalMinor: 6750 });
    const batteries = priceFreight(card, [box(1, 1, 1, 1)], "batteries");
    expect(batteries.surchargeMinor).toBe(1750);
  });

  it("prices LCL per CBM and FCL per container", () => {
    expect(priceFreight(SEA_CARD, [box(100, 100, 100, 200, 2)]).baseMinor).toBe(50000);
    const fcl: RateCard = { ...SEA_CARD, method: "sea_fcl_20", pricing: { type: "per_container", priceMinor: 350000 } };
    expect(priceFreight(fcl, [box(100, 100, 100, 200)])).toMatchObject({ baseMinor: 350000, chargeable: { unit: "container", value: 1 } });
  });

  it("needs at least one package", () => {
    expect(() => priceFreight(AIR_CARD, [])).toThrow();
  });
});
