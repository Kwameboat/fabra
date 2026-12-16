import { describe, expect, it } from "vitest";
import { checkoutTotals, deliveryFeeFor, GH_REGIONS } from "@/lib/pricing/delivery";
import { CONFIG } from "../fixtures/pricing";

describe("delivery fees", () => {
  it("has all 16 regions", () => {
    expect(GH_REGIONS).toHaveLength(16);
  });

  it("uses the region fee, else the default", () => {
    expect(deliveryFeeFor("Greater Accra", CONFIG)).toBe(3000);
    expect(deliveryFeeFor("Volta", CONFIG)).toBe(6000);
  });

  it("pickup adds nothing", () => {
    expect(checkoutTotals(123_400, { method: "pickup" }, CONFIG)).toEqual({ quoteTotalMinor: 123_400, deliveryFeeMinor: 0, deliveryPaymentFeeMinor: 0, totalMinor: 123_400 });
  });

  it("grosses up the delivery fee for the payment fee and rounds up to GH₵1", () => {
    // 3000 / (1 - 1.95%) = 3059.66 -> fee 60, rounded 3100
    const t = checkoutTotals(123_400, { method: "delivery", region: "Greater Accra" }, CONFIG);
    expect(t).toEqual({ quoteTotalMinor: 123_400, deliveryFeeMinor: 3000, deliveryPaymentFeeMinor: 100, totalMinor: 126_500 });
  });

  it("absorb mode and free regions", () => {
    expect(checkoutTotals(1000, { method: "delivery", region: "Ashanti" }, { ...CONFIG, payment_fee_mode: "absorb" }).totalMinor).toBe(5500);
    const free = { ...CONFIG, delivery_fee_minor_by_region: { default: 0 } };
    expect(checkoutTotals(1000, { method: "delivery", region: "Oti" }, free).totalMinor).toBe(1000);
  });
});
