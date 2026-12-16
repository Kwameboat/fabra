import { describe, expect, it } from "vitest";
import { priceQuote, PricingError } from "@/lib/pricing/engine";
import type { PricingInput } from "@/lib/pricing/types";
import { AIR_CARD, CONFIG, DUTY, FX, SEA_CARD } from "../fixtures/pricing";

const tshirt = { key: "a", unitPriceFen: 1850, quantity: 2, weightKgPerUnit: 0.22, category: "clothing", sellerKey: "s1" };
const base: PricingInput = { items: [tshirt], method: "air", config: CONFIG, fx: FX, rateCard: AIR_CARD, dutyBpsByCategory: DUTY };

const line = (q: ReturnType<typeof priceQuote>, code: string) => q.lines.find((l) => l.code === code);

describe("priceQuote (worked example)", () => {
  const q = priceQuote(base);

  it("converts goods with the FX margin, rounding up", () => {
    // 3700 fen × 2.05 × 1.03 = 7812.55 -> 7813 ; 1000 × 2.05 × 1.03 = 2111.5 -> 2112
    expect(line(q, "goods")?.amountMinor).toBe(7813);
    expect(line(q, "china_delivery")?.amountMinor).toBe(2112);
    expect(q.goodsMinor).toBe(9925);
  });

  it("applies the minimum service fee", () => {
    expect(q.serviceFeeMinor).toBe(3000); // 8% of 99.25 = 7.94 < 30.00
  });

  it("prices air freight on chargeable weight rounded to 0.5 kg", () => {
    expect(q.chargeable).toEqual({ unit: "kg", value: 0.5 }); // 0.44 kg -> 0.5
    expect(q.freightMinor).toBe(8880); // $6.00 × 14.8
  });

  it("estimates duty on goods + freight", () => {
    expect(q.dutyMinor).toBe(3761); // (9925 + 8880) × 20% = 3761
  });

  it("grosses up the payment fee and rounds the total to whole cedis", () => {
    expect(q.subtotalMinor).toBe(25566);
    expect(q.paymentFeeMinor).toBe(509); // 25566 × 0.0195 / 0.9805 = 508.46 -> 509
    expect(q.totalMinor).toBe(26100);
    expect(line(q, "rounding")?.amountMinor).toBe(25);
  });

  it("lines always add up to the total", () => {
    expect(q.lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(q.totalMinor);
  });

  it("is deterministic", () => {
    expect(priceQuote(base)).toEqual(q);
  });

  it("is not estimated when weights are known (except China delivery and duty)", () => {
    expect(q.weightEstimated).toBe(false);
    expect(line(q, "freight")?.estimated).toBe(false);
    expect(line(q, "duty")?.estimated).toBe(true);
    expect(q.transitDays).toEqual({ min: 7, max: 14 });
  });
});

describe("priceQuote rules", () => {
  it("uses a category default weight when unknown and marks freight estimated", () => {
    const q = priceQuote({ ...base, items: [{ ...tshirt, weightKgPerUnit: null }] });
    expect(q.weightEstimated).toBe(true);
    expect(q.items[0]).toMatchObject({ weightKgPerUnit: 0.4, weightEstimated: true });
    expect(line(q, "freight")).toMatchObject({ estimated: true });
    expect(line(q, "freight")?.note).toMatch(/weighed/);
  });

  it("falls back to the default category weight", () => {
    const q = priceQuote({ ...base, items: [{ ...tshirt, weightKgPerUnit: null, category: "unknown" }] });
    expect(q.items[0]?.weightKgPerUnit).toBe(0.5);
  });

  it("charges China delivery once per seller", () => {
    const q = priceQuote({ ...base, items: [tshirt, { ...tshirt, key: "b" }, { ...tshirt, key: "c", sellerKey: "s2" }] });
    expect(line(q, "china_delivery")?.note).toBe("2 seller(s)");
    expect(line(q, "china_delivery")?.amountMinor).toBe(4223); // 2000 × 2.05 × 1.03 = 4223
  });

  it("uses the percentage service fee above the minimum", () => {
    const q = priceQuote({ ...base, items: [{ ...tshirt, unitPriceFen: 100_000, quantity: 1 }] });
    expect(q.serviceFeeMinor).toBe(Math.ceil(q.goodsMinor * 0.08));
  });

  it("uses higher weight breaks for heavier shipments", () => {
    const q = priceQuote({ ...base, items: [{ ...tshirt, weightKgPerUnit: 1, quantity: 25 }] });
    expect(q.chargeable.value).toBe(25);
    expect(q.freightMinor).toBe(Math.ceil(25 * 1000 * 14.8)); // $10/kg break
  });

  it("weights duty by item value across categories", () => {
    const q = priceQuote({
      ...base,
      items: [
        { ...tshirt, unitPriceFen: 1000, quantity: 1 },
        { ...tshirt, key: "b", unitPriceFen: 1000, quantity: 1, category: "electronics" },
      ],
    });
    // 50% at 20% + 50% at 10% = 15%
    expect(q.dutyMinor).toBe(Math.ceil((q.goodsMinor + q.freightMinor) * 0.15));
  });

  it("can absorb the payment fee", () => {
    const q = priceQuote({ ...base, config: { ...CONFIG, payment_fee_mode: "absorb" } });
    expect(q.paymentFeeMinor).toBe(0);
    expect(line(q, "payment_fee")).toBeUndefined();
  });

  it("omits the rounding line when the total is already whole", () => {
    const q = priceQuote({ ...base, config: { ...CONFIG, round_total_to_minor: 1 } });
    expect(line(q, "rounding")).toBeUndefined();
  });

  it("prices sea freight per CBM with the W/M rule and marks it estimated", () => {
    const q = priceQuote({ ...base, method: "sea", rateCard: SEA_CARD, items: [{ ...tshirt, weightKgPerUnit: 1, quantity: 100 }] });
    // 100 kg × 0.005 = 0.5 CBM vs 0.1 t -> 0.5 units × $250
    expect(q.chargeable).toEqual({ unit: "cbm", value: 0.5 });
    expect(q.freightMinor).toBe(Math.ceil(12500 * 14.8));
    expect(line(q, "freight")?.label).toBe("Sea freight to Ghana");
    expect(line(q, "freight")?.estimated).toBe(true);
  });

  it("accepts GHS rate cards without conversion", () => {
    const q = priceQuote({ ...base, rateCard: { ...AIR_CARD, currency: "GHS" } });
    expect(q.freightMinor).toBe(600);
  });

  it.each([
    [{ items: [] }, "NO_ITEMS"],
    [{ items: [{ ...tshirt, quantity: 0 }] }, "BAD_QUANTITY"],
    [{ items: [{ ...tshirt, quantity: 1.5 }] }, "BAD_QUANTITY"],
    [{ items: [{ ...tshirt, unitPriceFen: -1 }] }, "BAD_QUANTITY"],
    [{ method: "sea" as const }, "METHOD_MISMATCH"],
    [{ dutyBpsByCategory: { clothing: 100 } }, "BAD_CONFIG"],
    [{ items: [{ ...tshirt, weightKgPerUnit: null, category: "x" }], config: { ...CONFIG, default_weight_kg_by_category: {} } }, "BAD_CONFIG"],
  ])("rejects invalid input %#", (override, code) => {
    expect(() => priceQuote({ ...base, ...override } as PricingInput)).toThrow(expect.objectContaining({ code }));
    expect(() => priceQuote({ ...base, ...override } as PricingInput)).toThrow(PricingError);
  });
});

describe("special goods", () => {
  it("adds the rate card special-cargo surcharge for batteries by air", () => {
    const card = { ...AIR_CARD, surcharges: { ...AIR_CARD.surcharges, specialCargoBps: 5000 } };
    const normal = priceQuote({ ...base, rateCard: card });
    const special = priceQuote({ ...base, rateCard: card, specialGoods: true });
    expect(special.freightMinor).toBe(Math.ceil(normal.freightMinor * 1.5));
    expect(special.lines.find((l) => l.code === "freight")?.note).toMatch(/special-goods/);
  });
});
