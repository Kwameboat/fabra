import "server-only";
import { addHours } from "./time";
import { getProductCached } from "@/lib/catalog/service";
import { PLATFORM_LABELS, type Platform, type Product } from "@/lib/catalog/types";
import { unitPriceFen, validateLine } from "@/lib/catalog/variants";
import { typicalWeightKg } from "@/lib/catalog/weights";
import { loadDutyBps, loadPricingConfig, loadProhibitedItems, loadPurchaseRateCard } from "@/lib/config/pricing";
import { db, schema } from "@/lib/db";
import { getCurrentRates } from "@/lib/fx/service";
import { formatMoney } from "@/lib/money";
import { priceQuote } from "@/lib/pricing/engine";
import { checkProhibited } from "@/lib/pricing/prohibited";
import type { PurchaseMethod } from "@/lib/pricing/types";

export class QuoteError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "QuoteError";
  }
}

export interface QuoteLineRequest {
  platform: Platform;
  productId: string;
  skuId: string;
  /** Customer's own colour/size choice (listings without an options list); shown to staff on the order. */
  note?: string;
  quantity: number;
}

export interface CreateQuoteInput {
  userId: string | null;
  lines: QuoteLineRequest[];
  method: PurchaseMethod;
  request?: { inputType: "url" | "image" | "text"; rawInput?: string; imagePath?: string };
}

/**
 * Builds an all-in GHS quote for one or more products and stores it. Prices, stock, weights and
 * rates only ever come from the catalogue, config and FX tables (never from the client).
 */
export async function createQuote(input: CreateQuoteInput): Promise<{ quoteId: string }> {
  if (input.lines.length === 0) throw new QuoteError("Add at least one item.", "NO_ITEMS");
  if (input.lines.length > 30) throw new QuoteError("A quote can hold up to 30 items.", "TOO_MANY");

  const products: Product[] = await Promise.all(input.lines.map((l) => getProductCached(l.platform, l.productId)));
  const [config, fx, rateCard, dutyBps, rules] = await Promise.all([
    loadPricingConfig(),
    getCurrentRates(),
    loadPurchaseRateCard(input.method),
    loadDutyBps("GH"),
    loadProhibitedItems(),
  ]);
  if (!rateCard) throw new QuoteError(`${input.method === "air" ? "Air" : "Sea"} shipping from China isn't available right now.`, "NO_RATE");

  let specialGoods = false;
  products.forEach((p, i) => {
    const line = input.lines[i]!;
    const problem = validateLine(p, line.skuId, line.quantity);
    if (problem) throw new QuoteError(`${p.titleEn}: ${problem.message}`, problem.code);
    const check = checkProhibited(p, rules.map((r) => ({ ...r, keywords: r.keywords ?? [] })));
    if (check.blocked) {
      throw new QuoteError(`We can't buy or ship “${p.titleEn}”. ${check.matches[0]?.message ?? ""}`.trim(), "PROHIBITED");
    }
    specialGoods ||= check.specialGoods;
  });

  const breakdown = priceQuote({
    method: input.method,
    config,
    fx,
    rateCard,
    dutyBpsByCategory: { default: 0, ...dutyBps },
    specialGoods,
    items: products.map((p, i) => {
      const line = input.lines[i]!;
      const variant = p.variants.find((v) => v.skuId === line.skuId)!;
      return {
        key: String(i),
        unitPriceFen: unitPriceFen(p, variant, line.quantity),
        quantity: line.quantity,
        weightKgPerUnit: p.weightKg,
        typicalWeightKg: typicalWeightKg(`${p.titleEn} ${p.title}`),
        category: p.category,
        sellerKey: `${p.platform}:${p.sellerId ?? p.sellerName}`,
      };
    }),
  });

  if (breakdown.goodsMinor < config.min_order_value_minor) {
    throw new QuoteError(
      `The minimum order is ${formatMoney(config.min_order_value_minor)} of goods. Add a few more pieces or another item so shipping is worth it.`,
      "BELOW_MIN_ORDER",
    );
  }

  const now = new Date();
  return db.transaction(async (tx) => {
    let quoteRequestId: string | null = null;
    if (input.request) {
      const [qr] = await tx
        .insert(schema.quoteRequests)
        .values({ userId: input.userId, inputType: input.request.inputType, rawInput: input.request.rawInput, imagePath: input.request.imagePath })
        .returning({ id: schema.quoteRequests.id });
      quoteRequestId = qr!.id;
    }
    const [quote] = await tx
      .insert(schema.quotes)
      .values({
        userId: input.userId,
        quoteRequestId,
        shippingMethod: input.method,
        lineItems: breakdown.lines,
        fxRates: { ...fx, fxMarginBps: config.fx_margin_bps },
        pricingSnapshot: {
          config,
          rateCard: { id: rateCard.id, version: rateCard.version },
          dutyBps,
          specialGoods,
          chargeable: breakdown.chargeable,
          transitDays: breakdown.transitDays,
        },
        subtotalMinor: breakdown.subtotalMinor,
        paymentFeeMinor: breakdown.paymentFeeMinor,
        totalMinor: breakdown.totalMinor,
        weightEstimated: breakdown.weightEstimated,
        expiresAt: addHours(now, config.quote_validity_hours),
      })
      .returning({ id: schema.quotes.id });

    await tx.insert(schema.quoteItems).values(
      breakdown.items.map((it, i) => {
        const p = products[i]!;
        const line = input.lines[i]!;
        const variant = p.variants.find((v) => v.skuId === line.skuId)!;
        const { raw: _raw, ...snapshot } = p;
        return {
          quoteId: quote!.id,
          platform: p.platform,
          productId: p.productId,
          skuId: line.skuId,
          productSnapshot: {
            ...snapshot,
            selectedVariant: line.note ? { ...variant, attributes: { ...variant.attributes, "Your choice": line.note.slice(0, 120) } } : variant,
            platformLabel: PLATFORM_LABELS[p.platform],
          },
          quantity: it.quantity,
          unitPriceMinor: it.unitPriceFen,
          lineTotalMinor: it.lineTotalFen,
          currency: "CNY",
          weightKg: String(it.weightKgPerUnit),
          weightEstimated: it.weightEstimated,
        };
      }),
    );
    return { quoteId: quote!.id };
  });
}
