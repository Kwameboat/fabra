import { describe, expect, it } from "vitest";
import { regionOf } from "@/lib/shipping/countries";
import { estimateShipping, ghsToUsdMinor, matchLanes, spreadRange, toMetric, type EstimateConfig, type LaneCard } from "@/lib/shipping/estimate";
import { parseCsv, parseRateCsv, rateCardFromRecord, rateCardToRecord, RATE_CSV_HEADERS } from "@/lib/shipping/rate-csv";
import { resolvePlace } from "@/lib/shipping/resolve";
import type { Package } from "@/lib/shipping/types";
import { toCsv } from "@/lib/csv";

const base = {
  version: 1,
  cargoType: "general" as const,
  surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 0, destinationFeeMinor: 0 },
  volumetricDivisor: null,
  minChargeMinor: 0,
  currency: "USD" as const,
  originCity: null,
  destCountry: "GH",
  destCity: null,
  forwarder: "F",
  validFrom: "2026-01-01",
  validTo: null,
  isPlaceholder: false,
};
const card = (id: string, o: Partial<LaneCard>): LaneCard =>
  ({ ...base, id, name: id, method: "air", originCountry: null, originRegion: null, pricing: { type: "per_kg", roundingKg: 0.5, breaks: [{ minKg: 0, ratePerKgMinor: 1000 }] }, transitDaysMin: 5, transitDaysMax: 10, ...o }) as LaneCard;

const UK_AIR = card("uk-air", { originCountry: "GB", originRegion: "UK", surcharges: { ...base.surcharges, fuelBps: 1000, destinationFeeMinor: 1500 } });
const UK_EXPRESS = card("uk-express", { originCountry: "GB", method: "express", pricing: { type: "per_kg", roundingKg: 0.5, breaks: [{ minKg: 0, ratePerKgMinor: 2000 }] }, transitDaysMin: 3, transitDaysMax: 5 });
const UK_LCL = card("uk-lcl", { originCountry: "GB", method: "sea_lcl", pricing: { type: "per_cbm", ratePerCbmMinor: 15000, minCbm: 1 }, transitDaysMin: 30, transitDaysMax: 45 });
const UK_FCL = card("uk-fcl", { originCountry: "GB", method: "sea_fcl_20", pricing: { type: "per_container", priceMinor: 250000 }, transitDaysMin: 30, transitDaysMax: 45 });
const LONDON_AIR = card("london-air", { originCountry: "GB", originCity: "London" });
const EUROPE_AIR = card("europe-air", { originRegion: "Europe" });
const ROW_AIR = card("row-air", { originRegion: "Rest of world", pricing: { type: "per_kg", roundingKg: 0.5, breaks: [{ minKg: 0, ratePerKgMinor: 1200 }] } });
const UK_AIR_BATTERY = card("uk-air-bat", { originCountry: "GB", cargoType: "batteries" });
const EXPIRED = card("expired", { originCountry: "GB", method: "express", validTo: "2026-06-30" });

const CONFIG: EstimateConfig = { spreadBps: 1000, fclSuggestCbm: 15, insuranceBps: 150, usdGhs: "15", dutyBps: 2000, dutyVerified: false, localDeliveryGhsMinor: 0, today: "2026-12-16" };
const box = (l: number, w: number, h: number, kg: number, quantity = 1): Package => ({ lengthCm: l, widthCm: w, heightCm: h, weightKg: kg, quantity });

describe("lane matching", () => {
  const req = (country: string, city?: string, cargoType: LaneCard["cargoType"] = "general") => ({ origin: { country, city }, destination: { country: "GH" }, cargoType });
  it("falls back from city to country to region to Rest of world", () => {
    const cards = [UK_AIR, LONDON_AIR, EUROPE_AIR, ROW_AIR];
    expect(matchLanes(cards, req("GB", "london"), CONFIG.today).get("air")).toMatchObject({ card: { id: "london-air" }, match: "city" });
    expect(matchLanes(cards, req("GB", "Leeds"), CONFIG.today).get("air")).toMatchObject({ card: { id: "uk-air" }, match: "country" });
    expect(matchLanes(cards, req("DE"), CONFIG.today).get("air")).toMatchObject({ card: { id: "europe-air" }, match: "region" });
    expect(matchLanes(cards, req("BR"), CONFIG.today).get("air")).toMatchObject({ card: { id: "row-air" }, match: "rest_of_world" });
  });

  it("prefers a card for the exact cargo type and skips expired or other-destination cards", () => {
    expect(matchLanes([UK_AIR, UK_AIR_BATTERY], req("GB", undefined, "batteries"), CONFIG.today).get("air")!.card.id).toBe("uk-air-bat");
    expect(matchLanes([UK_AIR, UK_AIR_BATTERY], req("GB"), CONFIG.today).get("air")!.card.id).toBe("uk-air");
    expect(matchLanes([EXPIRED], req("GB"), CONFIG.today).size).toBe(0);
    expect(matchLanes([{ ...UK_AIR, destCountry: "NG" }], req("GB"), CONFIG.today).size).toBe(0);
  });

  it("maps countries to regions", () => {
    expect(regionOf("cn")).toBe("China");
    expect(regionOf("FR")).toBe("Europe");
    expect(regionOf("NG")).toBe("Rest of world");
  });
});

describe("estimateShipping", () => {
  const two = [box(50, 40, 30, 12), box(60, 40, 40, 15)];
  const req = { origin: { country: "GB" }, destination: { country: "GH" }, packages: two, cargoType: "general" as const };

  it("prices each method, converts to GHS/USD, sorts by price and tags cheapest and fastest", () => {
    const r = estimateShipping(req, [UK_AIR, UK_EXPRESS, UK_LCL, UK_FCL], CONFIG);
    expect(r.methods.map((m) => m.method)).toEqual(["sea_lcl", "air", "express"]); // FCL hidden below 15 CBM
    const air = r.methods.find((m) => m.method === "air")!;
    // Air: actual 27 kg, volumetric 10 + 16 = 26 → 27 kg × $10 = $270, +10% fuel, +$15 fee, at 15 GHS/USD.
    expect(air.chargeable).toEqual({ unit: "kg", value: 27 });
    expect(air.breakdown).toMatchObject({ freightMinor: 405000, surchargeMinor: 40500, feesMinor: 22500, dutyMinor: 0 });
    expect(air.totalMinor).toBe(468000);
    expect(air.lowMinor).toBe(421200);
    expect(air.highMinor).toBe(514800);
    expect(air.usd.totalMinor).toBe(31200);
    expect(r.methods[0]!.tags).toEqual(["cheapest"]);
    expect(r.methods.find((m) => m.method === "express")!.tags).toEqual(["fastest"]);
    expect(r).toMatchObject({ actualKg: 27, totalCbm: 0.156, suggestFcl: false, duty: "needs_value", noRates: false });
  });

  it("adds insurance and a CIF duty estimate when a value is declared, plus door delivery", () => {
    const r = estimateShipping({ ...req, declaredValue: { amountMinor: 50000, currency: "USD" }, insurance: true, methods: ["air"] }, [UK_AIR, UK_EXPRESS], { ...CONFIG, localDeliveryGhsMinor: 4500 });
    expect(r.methods).toHaveLength(1);
    const air = r.methods[0]!;
    // Value $500 = GH₵7,500; insurance 1.5% = 112.50; duty 20% of (7500 + 4680 + 112.50) = 2458.50
    expect(air.breakdown.insuranceMinor).toBe(11250);
    expect(air.breakdown.dutyMinor).toBe(245850);
    expect(air.breakdown.localDeliveryMinor).toBe(4500);
    expect(air.totalMinor).toBe(468000 + 11250 + 245850 + 4500);
    expect(r.duty).toBe("included");
  });

  it("says duties aren't included where no config exists", () => {
    expect(estimateShipping({ ...req, declaredValue: { amountMinor: 100, currency: "USD" } }, [UK_AIR], { ...CONFIG, dutyBps: null }).duty).toBe("not_included");
  });

  it("suggests and shows a full container for big volumes", () => {
    const big = [box(120, 100, 100, 300, 14)]; // 16.8 CBM
    const r = estimateShipping({ ...req, packages: big }, [UK_LCL, UK_FCL], CONFIG);
    expect(r.suggestFcl).toBe(true);
    expect(r.methods.map((m) => m.method)).toEqual(["sea_fcl_20", "sea_lcl"]);
  });

  it("applies the special-cargo surcharge for batteries on a general card", () => {
    const withSpecial = { ...UK_AIR, surcharges: { ...UK_AIR.surcharges, fuelBps: 0, destinationFeeMinor: 0, specialCargoBps: 3000 } };
    const r = estimateShipping({ ...req, cargoType: "batteries" }, [withSpecial], CONFIG);
    expect(r.methods[0]!.breakdown.surchargeMinor).toBe(121500);
  });

  it("reports no rates instead of inventing a price", () => {
    const r = estimateShipping({ ...req, origin: { country: "BR" } }, [UK_AIR], CONFIG);
    expect(r).toMatchObject({ noRates: true, methods: [] });
    expect(() => estimateShipping({ ...req, packages: [] }, [UK_AIR], CONFIG)).toThrow();
  });
});

describe("helpers", () => {
  it("converts inches and pounds", () => {
    expect(toMetric(box(10, 20, 30, 22), { length: "in", weight: "lb" })).toEqual({ lengthCm: 25.4, widthCm: 50.8, heightCm: 76.2, weightKg: 9.979, quantity: 1 });
    expect(toMetric(box(10, 20, 30, 22), { length: "cm", weight: "kg" })).toEqual(box(10, 20, 30, 22));
  });

  it("rounds ranges outwards to whole cedis and converts to USD", () => {
    expect(spreadRange(10050, 1000)).toEqual({ lowMinor: 9000, highMinor: 11100 });
    expect(ghsToUsdMinor(15000, "15")).toBe(1000);
    expect(ghsToUsdMinor(1, "15")).toBe(0);
  });

  it("resolves places people type", () => {
    expect(resolvePlace("Dubai")).toEqual({ country: "AE", city: "Dubai" });
    expect(resolvePlace("uk")).toEqual({ country: "GB" });
    expect(resolvePlace("Germany")).toEqual({ country: "DE" });
    expect(resolvePlace("kumasi")).toEqual({ country: "GH", city: "Kumasi" });
    expect(resolvePlace("cn")).toEqual({ country: "CN" });
    expect(resolvePlace("Atlantis")).toBeNull();
  });
});

describe("rate card CSV", () => {
  it("round-trips a card through export and import", () => {
    const rec = rateCardToRecord({ ...UK_AIR, id: "8b1f7c4e-3c55-4a39-9d36-0a1f2b3c4d5e", active: true });
    expect(rec.weight_breaks).toBe("0:10.00");
    const csv = toCsv([...RATE_CSV_HEADERS], [RATE_CSV_HEADERS.map((h) => rec[h])]);
    const { cards, errors } = parseRateCsv(csv);
    expect(errors).toEqual([]);
    expect(cards[0]).toMatchObject({ id: rec.id, originCountry: "GB", method: "air", pricing: UK_AIR.pricing, surcharges: UK_AIR.surcharges, minChargeMinor: 0, active: true });
  });

  it("parses a forwarder sheet with quoted fields and reports bad lines", () => {
    const csv = [
      "name,origin_country,method,weight_breaks,currency,transit_days_min,transit_days_max,valid_from,fuel_pct",
      '"Dubai, air",AE,air,0:7.00;46:6.00,USD,5,8,2026-12-01,5',
      "Bad,AE,boat,,USD,5,8,2026-12-01,",
      "No breaks,AE,air,,USD,5,8,2026-12-01,",
    ].join("\n");
    const { cards, errors } = parseRateCsv(csv);
    expect(cards[0]).toMatchObject({ name: "Dubai, air", pricing: { type: "per_kg", breaks: [{ minKg: 0, ratePerKgMinor: 700 }, { minKg: 46, ratePerKgMinor: 600 }] }, surcharges: { fuelBps: 500 } });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^Line 3: method must be/);
    expect(errors[1]).toMatch(/^Line 4: weight_breaks is required/);
  });

  it("validates lanes", () => {
    const ok = { name: "UK sea", origin_country: "GB", method: "sea_lcl", rate_per_cbm: "150", transit_days_min: "30", transit_days_max: "45", valid_from: "2026-01-01" };
    expect(rateCardFromRecord(ok).pricing).toEqual({ type: "per_cbm", ratePerCbmMinor: 15000, minCbm: 1 });
    expect(() => rateCardFromRecord({ ...ok, origin_country: "" })).toThrow(/origin_country or origin_region/);
    expect(() => rateCardFromRecord({ ...ok, origin_region: "Mars", origin_country: "" })).toThrow(/origin_region/);
    expect(() => rateCardFromRecord({ ...ok, transit_days_max: "10" })).toThrow(/at least/);
    expect(() => rateCardFromRecord({ ...ok, valid_to: "2025-01-01" })).toThrow(/before/);
    expect(() => rateCardFromRecord({ ...ok, rate_per_cbm: "abc" })).toThrow(/amount/);
  });

  it("parses CSV edge cases", () => {
    expect(parseCsv('a,b\r\n"x ""y""","1\n2"\n\n')).toEqual([["a", "b"], ['x "y"', "1\n2"]]);
  });
});
