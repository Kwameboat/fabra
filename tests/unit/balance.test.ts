import { describe, expect, it } from "vitest";
import { freightBalance } from "@/lib/pricing/balance";
import { AIR_CARD, CONFIG, FX, SEA_CARD } from "../fixtures/pricing";

const base = { card: AIR_CARD, method: "air" as const, specialGoods: false, quotedChargeable: 2.5, quotedFreightMinor: 44_400, usdGhs: FX.USD_GHS, config: CONFIG };

describe("freightBalance", () => {
  it("absorbs differences within the weight tolerance", () => {
    // 2.7 kg ≤ 2.5 × 1.10 = 2.75 kg
    const r = freightBalance({ ...base, actual: { weightKg: 2.7, volumeCbm: null } });
    expect(r).toMatchObject({ withinTolerance: true, balanceMinor: 0, actualChargeable: 3 });
  });

  it("charges the full freight difference above the tolerance, with payment fee, rounded up", () => {
    // 2.9 kg -> 3.0 chargeable × $12 = $36 × 14.8 = GH₵532.80; diff 88.80 + 1.95% gross-up -> GH₵91
    const r = freightBalance({ ...base, actual: { weightKg: 2.9, volumeCbm: null } });
    expect(r.actualFreightMinor).toBe(53_280);
    expect(r.withinTolerance).toBe(false);
    expect(r.balanceMinor).toBe(9_100);
  });

  it("never charges when the re-priced freight isn't higher", () => {
    const r = freightBalance({ ...base, quotedFreightMinor: 60_000, actual: { weightKg: 2.9, volumeCbm: null } });
    expect(r.balanceMinor).toBe(0);
  });

  it("absorb mode skips the payment fee", () => {
    const r = freightBalance({ ...base, config: { ...CONFIG, payment_fee_mode: "absorb" }, actual: { weightKg: 2.9, volumeCbm: null } });
    expect(r.balanceMinor).toBe(8_900);
  });

  it("sea uses the measured volume, or estimates it from weight", () => {
    // quoted 0.1 CBM (minimum) × $250 = $25 × 14.8 = GH₵370
    const sea = { ...base, card: SEA_CARD, method: "sea" as const, quotedChargeable: 0.1, quotedFreightMinor: 37_000 };
    expect(freightBalance({ ...sea, actual: { weightKg: 20, volumeCbm: 0.105 } }).balanceMinor).toBe(0);
    const big = freightBalance({ ...sea, actual: { weightKg: 20, volumeCbm: 0.3 } });
    expect(big.actualChargeable).toBeCloseTo(0.3, 3);
    expect(big.balanceMinor).toBe(75_500); // GH₵1,110 - GH₵370 = 740 + fee, rounded
    expect(freightBalance({ ...sea, actual: { weightKg: 20, volumeCbm: null } }).actualChargeable).toBeCloseTo(0.1, 2);
  });

  it("rejects a missing weight", () => {
    expect(() => freightBalance({ ...base, actual: { weightKg: 0, volumeCbm: null } })).toThrow();
  });
});
