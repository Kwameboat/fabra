import "server-only";
import { loadPricingConfig, loadPurchaseRateCard } from "@/lib/config/pricing";
import { getCurrentRates } from "@/lib/fx/service";
import { logger } from "@/lib/logger";
import type { ItemShippingParams } from "./item-estimate";

const TTL_MS = 10 * 60_000;
let cache: { at: number; value: (ItemShippingParams & { defaultWeights: Record<string, number>; minOrderMinor: number }) | null } | undefined;

/**
 * China → Ghana rate cards, FX and default weights for product shipping estimates, held for 10
 * minutes (cards and search pages show an estimate on every product). Null if pricing isn't set up.
 */
export async function loadItemShippingParams(): Promise<(ItemShippingParams & { defaultWeights: Record<string, number>; minOrderMinor: number }) | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value: (ItemShippingParams & { defaultWeights: Record<string, number>; minOrderMinor: number }) | null = null;
  try {
    const [config, fx, air, sea] = await Promise.all([loadPricingConfig(), getCurrentRates(), loadPurchaseRateCard("air"), loadPurchaseRateCard("sea")]);
    value = { air, sea, usdGhs: fx.USD_GHS, cbmPerKg: config.default_cbm_per_kg, defaultWeights: config.default_weight_kg_by_category, minOrderMinor: config.min_order_value_minor };
  } catch (err) {
    logger.warn({ err: String(err) }, "Shipping estimate settings unavailable");
  }
  cache = { at: Date.now(), value };
  return value;
}

/** Tests only. */
export function resetItemShippingParams() {
  cache = undefined;
}
