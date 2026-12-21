import { describe, expect, it } from "vitest";
import { choosePick } from "@/lib/catalog/trending";
import type { ProductSummary } from "@/lib/catalog/types";
import { shippingWeightKg, typicalWeightKg } from "@/lib/catalog/weights";
import { airFreightPerPieceMinor, itemFreight, type ItemShippingParams } from "@/lib/shipping/item-estimate";
import type { RateCard } from "@/lib/shipping/types";

const air: RateCard = {
  id: "air",
  version: 1,
  method: "air",
  cargoType: "general",
  pricing: { type: "per_kg", roundingKg: 0.5, breaks: [{ minKg: 0, ratePerKgMinor: 1000 }, { minKg: 21, ratePerKgMinor: 900 }] },
  surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 3000, originFeeMinor: 0, destinationFeeMinor: 0 },
  volumetricDivisor: 6000,
  minChargeMinor: 1000,
  currency: "USD",
  transitDaysMin: 7,
  transitDaysMax: 14,
};
const sea: RateCard = { ...air, id: "sea", method: "sea_lcl", pricing: { type: "per_cbm", ratePerCbmMinor: 25000, minCbm: 0.1 }, volumetricDivisor: null, minChargeMinor: 2500, transitDaysMin: 45, transitDaysMax: 60 };
const params: ItemShippingParams = { air, sea, usdGhs: "12.5", cbmPerKg: 0.005 };

describe("typical weights", () => {
  it("guesses light weights from English and Chinese titles", () => {
    expect(typicalWeightKg("Silicone phone case for iPhone 15")).toBe(0.05);
    expect(typicalWeightKg("真人发假发 直发")).toBe(0.35);
    expect(typicalWeightKg("Men's breathable running shoes")).toBe(0.9);
    expect(typicalWeightKg("Steel string for guitar")).toBeNull();
  });

  it("prefers the listing's weight, then the title, then the category default", () => {
    const defaults = { default: 0.5, clothing: 0.4 };
    expect(shippingWeightKg({ weightKg: 0.2, titleEn: "Wig" }, defaults)).toEqual({ kg: 0.2, estimated: false });
    expect(shippingWeightKg({ weightKg: null, titleEn: "Women's wig" }, defaults)).toEqual({ kg: 0.35, estimated: true });
    expect(shippingWeightKg({ weightKg: null, titleEn: "Something", category: "clothing" }, defaults)).toEqual({ kg: 0.4, estimated: true });
  });
});

describe("item shipping estimate", () => {
  it("prices air per piece without the minimum charge, in GHS", () => {
    // 0.05 kg × $10/kg = $0.50 → GHS 6.25
    expect(airFreightPerPieceMinor(params, 0.05)).toBe(625);
    expect(airFreightPerPieceMinor({ ...params, air: null }, 0.05)).toBeNull();
  });

  it("prices air and sea for a quantity like a quote does", () => {
    const [a, s] = itemFreight(params, 0.35, 20); // 7 kg air; sea min 0.1 CBM
    expect(a).toEqual({ method: "air", totalMinor: 87_500, transitDays: { min: 7, max: 14 } }); // 7 kg × $10 × 12.5
    expect(s).toEqual({ method: "sea", totalMinor: 31_250, transitDays: { min: 45, max: 60 } }); // 0.1 CBM × $250 × 12.5
  });
});

describe("Ghana best-seller picks", () => {
  const p = (id: string, platform: ProductSummary["platform"], yuan: number, title: string, trusted = false): ProductSummary => ({
    platform,
    productId: id,
    titleEn: title,
    image: "https://x/a.jpg",
    priceFen: yuan * 100,
    moq: 1,
    sellerRating: null,
    ...(trusted ? { trusted } : {}),
  });

  it("takes the cheapest light 1688 product under the cap, trusted suppliers first", () => {
    const items = [p("1", "taobao", 2, "Phone case"), p("2", "1688", 6, "Phone case"), p("3", "1688", 4, "Phone case"), p("4", "1688", 12, "Phone case"), p("5", "1688", 8, "Phone case", true)];
    expect(choosePick(items, { maxYuan: 10 }, new Set())?.productId).toBe("5");
    expect(choosePick(items.slice(0, 4), { maxYuan: 10 }, new Set())?.productId).toBe("3");
    expect(choosePick(items.slice(0, 4), { maxYuan: 10 }, new Set(["1688:3", "1688:2"]))).toBeUndefined();
  });

  it("skips heavy items", () => {
    expect(choosePick([p("6", "1688", 15, "Electric kettle 1.8 L")], { maxYuan: 20 }, new Set())).toBeUndefined();
  });
});

describe("1688 minimum order", () => {
  it("uses the first price break when the listing reports a lower minimum", async () => {
    const { withMinimumOrder } = await import("@/lib/catalog/service");
    const { MOCK_PRODUCTS } = await import("@/lib/catalog/fixtures/products");
    const base = { ...MOCK_PRODUCTS[0]!, moq: 1, priceTiers: [{ minQty: 3, priceFen: 3000 }, { minQty: 50, priceFen: 2500 }] };
    expect(withMinimumOrder(base).moq).toBe(3);
    expect(withMinimumOrder({ ...base, moq: 5 }).moq).toBe(5);
    expect(withMinimumOrder({ ...base, priceTiers: [] }).moq).toBe(1);
  });
});
