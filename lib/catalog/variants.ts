import type { Product, Variant } from "./types";

/**
 * Unit price (CNY fen) for a quantity. Product price tiers describe the base price by quantity;
 * a variant that costs more than the first tier keeps that premium at every tier.
 */
export function unitPriceFen(product: Pick<Product, "priceTiers">, variant: Pick<Variant, "priceFen">, qty: number): number {
  const tiers = [...product.priceTiers].sort((a, b) => a.minQty - b.minQty);
  if (tiers.length === 0) return variant.priceFen;
  const premium = Math.max(0, variant.priceFen - tiers[0]!.priceFen);
  const applicable = tiers.filter((t) => qty >= t.minQty).at(-1) ?? tiers[0]!;
  return applicable.priceFen + premium;
}

/** Distinct attribute names and their values, in first-seen order, for the variant picker. */
export function variantOptions(product: Pick<Product, "variants">): { name: string; values: string[] }[] {
  const map = new Map<string, string[]>();
  for (const v of product.variants) {
    for (const [k, val] of Object.entries(v.attributes)) {
      const list = map.get(k) ?? [];
      if (!list.includes(val)) list.push(val);
      map.set(k, list);
    }
  }
  return [...map.entries()].map(([name, values]) => ({ name, values }));
}

export function findVariant(product: Pick<Product, "variants">, selection: Record<string, string>): Variant | undefined {
  return product.variants.find((v) => Object.entries(v.attributes).every(([k, val]) => selection[k] === val));
}

export type LineProblem =
  | { code: "UNKNOWN_VARIANT"; message: string }
  | { code: "BELOW_MOQ"; message: string }
  | { code: "OUT_OF_STOCK"; message: string }
  | { code: "BAD_QUANTITY"; message: string };

/** Checks a cart/quote line against the product. Returns null when OK. */
export function validateLine(product: Pick<Product, "variants" | "moq">, skuId: string, quantity: number): LineProblem | null {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) {
    return { code: "BAD_QUANTITY", message: "Choose a quantity between 1 and 100,000." };
  }
  const variant = product.variants.find((v) => v.skuId === skuId);
  if (!variant) return { code: "UNKNOWN_VARIANT", message: "Please choose an option (colour, size…) that is available." };
  if (quantity < product.moq) {
    return { code: "BELOW_MOQ", message: `This seller sells at least ${product.moq} pieces per order (minimum order quantity).` };
  }
  if (variant.stock !== null && quantity > variant.stock) {
    return {
      code: "OUT_OF_STOCK",
      message: variant.stock === 0 ? "That option is out of stock." : `Only ${variant.stock} left in that option.`,
    };
  }
  return null;
}
