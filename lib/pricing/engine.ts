import { applyBps, ceilDiv, convertMinor } from "@/lib/fx/decimal";
import { roundUpTo } from "@/lib/money";
import { priceFreight } from "@/lib/shipping/engine";
import type { Package } from "@/lib/shipping/types";
import type { PricedItem, PricingInput, QuoteBreakdown, QuoteLine } from "./types";

export class PricingError extends Error {
  constructor(
    message: string,
    readonly code: "NO_ITEMS" | "BAD_QUANTITY" | "BAD_CONFIG" | "METHOD_MISMATCH",
  ) {
    super(message);
    this.name = "PricingError";
  }
}

/**
 * Pure pricing engine (§4.2). Everything is integer minor units; FX uses exact decimals.
 *
 *   goods_ghs     = (items + china delivery) CNY × CNY→GHS × (1 + fx margin)
 *   service_fee   = max(min fee, goods_ghs × service %)
 *   freight_ghs   = rate card price (USD) × USD→GHS            (one shipping engine, §4.7)
 *   duty_estimate = (goods_ghs + freight_ghs) × value-weighted duty % by category
 *   subtotal      = goods + service fee + freight + duty
 *   payment_fee   = subtotal × p / (1 − p)  (pass_on) or 0 (absorb)
 *   total         = round up(subtotal + payment fee, 1 GHS)
 */
export function priceQuote(input: PricingInput): QuoteBreakdown {
  const { items, config, fx, rateCard, method } = input;
  if (items.length === 0) throw new PricingError("Add at least one item", "NO_ITEMS");
  const expectedPricing = method === "air" ? "per_kg" : "per_cbm";
  if (rateCard.pricing.type !== expectedPricing) {
    throw new PricingError(`Rate card ${rateCard.id} is ${rateCard.pricing.type}, expected ${expectedPricing}`, "METHOD_MISMATCH");
  }
  if (input.dutyBpsByCategory.default === undefined) throw new PricingError("Duty config needs a default", "BAD_CONFIG");

  // --- Items -----------------------------------------------------------------
  let weightEstimated = false;
  const priced: PricedItem[] = items.map((it) => {
    if (!Number.isInteger(it.quantity) || it.quantity < 1) throw new PricingError(`Invalid quantity for ${it.key}`, "BAD_QUANTITY");
    if (!Number.isSafeInteger(it.unitPriceFen) || it.unitPriceFen < 0) throw new PricingError(`Invalid price for ${it.key}`, "BAD_QUANTITY");
    const known = it.weightKgPerUnit !== null && it.weightKgPerUnit > 0;
    if (!known) weightEstimated = true;
    const weight = known
      ? it.weightKgPerUnit!
      : (it.typicalWeightKg ?? config.default_weight_kg_by_category[it.category] ?? config.default_weight_kg_by_category.default);
    if (!weight) throw new PricingError(`No default weight for category ${it.category}`, "BAD_CONFIG");
    return {
      key: it.key,
      unitPriceFen: it.unitPriceFen,
      quantity: it.quantity,
      lineTotalFen: it.unitPriceFen * it.quantity,
      weightKgPerUnit: weight,
      weightEstimated: !known,
    };
  });

  const itemsFen = priced.reduce((s, i) => s + i.lineTotalFen, 0);
  const sellers = new Set(items.map((i) => i.sellerKey)).size;
  const chinaDeliveryFen = sellers * config.china_delivery_default_cny_minor;

  const itemsGhs = convertMinor(itemsFen, fx.CNY_GHS, config.fx_margin_bps);
  const chinaDeliveryGhs = convertMinor(chinaDeliveryFen, fx.CNY_GHS, config.fx_margin_bps);
  const goodsMinor = itemsGhs + chinaDeliveryGhs;

  // --- Service fee -------------------------------------------------------------
  const serviceFeeMinor = Math.max(config.min_service_fee_minor, applyBps(goodsMinor, config.service_fee_bps));

  // --- Freight (shared shipping engine) -----------------------------------------
  // Purchases have no measured dimensions: air uses actual weight; sea estimates volume from weight.
  const packages: Package[] = priced.map((p) => {
    if (method === "sea") {
      const cbm = p.weightKgPerUnit * config.default_cbm_per_kg;
      const sideCm = Math.cbrt(cbm) * 100;
      return { lengthCm: sideCm, widthCm: sideCm, heightCm: sideCm, weightKg: p.weightKgPerUnit, quantity: p.quantity };
    }
    return { lengthCm: 0, widthCm: 0, heightCm: 0, weightKg: p.weightKgPerUnit, quantity: p.quantity };
  });
  const freight = priceFreight(rateCard, packages, input.specialGoods ? "batteries" : "general");
  const freightMinor =
    rateCard.currency === "GHS" ? freight.totalMinor : convertMinor(freight.totalMinor, fx.USD_GHS, 0);
  const freightEstimated = weightEstimated || method === "sea";

  // --- Duty estimate: value-weighted bps across item categories -----------------
  const weightedBpsNumerator = items.reduce((s, it, idx) => {
    const bps = input.dutyBpsByCategory[it.category] ?? input.dutyBpsByCategory.default!;
    return s + BigInt(priced[idx]!.lineTotalFen) * BigInt(bps);
  }, 0n);
  const dutyMinor =
    itemsFen === 0
      ? 0
      : Number(ceilDiv(weightedBpsNumerator * BigInt(goodsMinor + freightMinor), BigInt(itemsFen) * 10_000n));

  // --- Totals ----------------------------------------------------------------------
  const subtotalMinor = goodsMinor + serviceFeeMinor + freightMinor + dutyMinor;
  const p = config.payment_fee_bps;
  const paymentFeeMinor =
    config.payment_fee_mode === "pass_on" && p > 0 ? Number(ceilDiv(BigInt(subtotalMinor) * BigInt(p), BigInt(10_000 - p))) : 0;
  const totalMinor = roundUpTo(subtotalMinor + paymentFeeMinor, config.round_total_to_minor);
  const roundingMinor = totalMinor - subtotalMinor - paymentFeeMinor;

  const unit = freight.chargeable.unit === "kg" ? "kg" : "CBM";
  const lines: QuoteLine[] = [
    { code: "goods", label: "Item price", amountMinor: itemsGhs, estimated: false, note: `${priced.reduce((s, i) => s + i.quantity, 0)} item(s), converted from Chinese yuan` },
    { code: "china_delivery", label: "Delivery to our China warehouse", amountMinor: chinaDeliveryGhs, estimated: true, note: `${sellers} seller(s)` },
    { code: "service_fee", label: "FaBraH service fee", amountMinor: serviceFeeMinor, estimated: false },
    {
      code: "freight",
      label: method === "air" ? "Air freight to Ghana" : "Sea freight to Ghana",
      amountMinor: freightMinor,
      estimated: freightEstimated,
      note: `${freight.chargeable.value} ${unit} chargeable${input.specialGoods ? ", includes special-goods (battery/liquid) handling" : ""}${freightEstimated ? ", final amount set when weighed at our warehouse" : ""}`,
    },
    { code: "duty", label: "Customs duty and taxes (estimate)", amountMinor: dutyMinor, estimated: true },
  ];
  if (paymentFeeMinor > 0) lines.push({ code: "payment_fee", label: "Payment processing fee", amountMinor: paymentFeeMinor, estimated: false });
  if (roundingMinor > 0) lines.push({ code: "rounding", label: "Rounding", amountMinor: roundingMinor, estimated: false });

  return {
    currency: "GHS",
    lines,
    items: priced,
    goodsMinor,
    serviceFeeMinor,
    freightMinor,
    dutyMinor,
    subtotalMinor,
    paymentFeeMinor,
    totalMinor,
    weightEstimated,
    chargeable: freight.chargeable,
    transitDays: { min: rateCard.transitDaysMin, max: rateCard.transitDaysMax },
  };
}
