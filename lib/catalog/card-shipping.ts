import "server-only";
import { airFreightPerPieceMinor } from "@/lib/shipping/item-estimate";
import { loadItemShippingParams } from "@/lib/shipping/item-params";
import type { ProductSummary } from "./types";
import { shippingWeightKg } from "./weights";

/**
 * Estimated air freight per piece for product cards, keyed `platform:productId`. Empty when
 * shipping rates aren't set up, so cards simply leave the line out.
 */
export async function cardShipping(items: ProductSummary[]): Promise<Map<string, number>> {
  const params = await loadItemShippingParams();
  const out = new Map<string, number>();
  if (!params) return out;
  for (const p of items) {
    const minor = airFreightPerPieceMinor(params, shippingWeightKg(p, params.defaultWeights).kg);
    if (minor) out.set(`${p.platform}:${p.productId}`, minor);
  }
  return out;
}
