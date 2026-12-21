import { z } from "zod";

export const PLATFORMS = ["1688", "taobao", "tmall", "pinduoduo", "aliexpress"] as const;
export const platformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof platformSchema>;

export const PLATFORM_LABELS: Record<Platform, string> = {
  "1688": "1688",
  taobao: "Taobao",
  tmall: "Tmall",
  pinduoduo: "Pinduoduo",
  aliexpress: "AliExpress",
};

export const variantSchema = z.object({
  skuId: z.string(),
  /** e.g. { Colour: "Black", Size: "XL" } (English); originals kept in attributesOriginal. */
  attributes: z.record(z.string(), z.string()),
  attributesOriginal: z.record(z.string(), z.string()).optional(),
  /** Unit price in CNY fen. */
  priceFen: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative().nullable(),
  image: z.string().optional(),
});
export type Variant = z.infer<typeof variantSchema>;

export const priceTierSchema = z.object({
  minQty: z.number().int().positive(),
  priceFen: z.number().int().nonnegative(),
});
export type PriceTier = z.infer<typeof priceTierSchema>;

export const productSchema = z.object({
  sourceUrl: z.string().url(),
  platform: platformSchema,
  productId: z.string().min(1),
  title: z.string(),
  titleEn: z.string(),
  images: z.array(z.string()).min(1),
  variants: z.array(variantSchema).min(1),
  /** Quantity price breaks (1688 style). Applies when a variant has no own tiering. */
  priceTiers: z.array(priceTierSchema).default([]),
  moq: z.number().int().positive().default(1),
  sellerName: z.string(),
  sellerId: z.string().optional(),
  /** 0–5 */
  sellerRating: z.number().min(0).max(5).nullable(),
  /** Per unit, kg; null if the provider doesn't know. */
  weightKg: z.number().positive().nullable(),
  /** Category used for default weights, duty and prohibited-item checks. */
  category: z.string().default("default"),
  raw: z.unknown().optional(),
});
export type Product = z.infer<typeof productSchema>;

export const productSummarySchema = z.object({
  platform: platformSchema,
  productId: z.string(),
  titleEn: z.string(),
  image: z.string(),
  /** Lowest variant price in CNY fen. */
  priceFen: z.number().int().nonnegative(),
  moq: z.number().int().positive(),
  sellerRating: z.number().min(0).max(5).nullable(),
  /** Tmall store, or a certified 1688 supplier with 3+ years on the platform. */
  trusted: z.boolean().optional(),
  /** Quantity price breaks (1688). */
  priceTiers: z.array(priceTierSchema).optional(),
  sellerName: z.string().optional(),
});
export type ProductSummary = z.infer<typeof productSummarySchema>;

/**
 * 1688 is FaBraH's main source: factory and wholesale prices, MOQs and price breaks suit traders
 * buying to resell in Ghana. Other marketplaces stay available for single retail pieces.
 */
export const MAIN_PLATFORM: Platform = "1688";

/** Puts 1688 products first, keeping the order within each group (trusted sellers stay on top). */
export function mainPlatformFirst<T extends { platform: Platform }>(items: T[]): T[] {
  return [...items.filter((p) => p.platform === MAIN_PLATFORM), ...items.filter((p) => p.platform !== MAIN_PLATFORM)];
}

/** Cheapest price break (biggest quantity), when it beats the listed price. */
export function bulkPrice(p: { priceFen: number; priceTiers?: PriceTier[] }): PriceTier | null {
  const best = p.priceTiers?.reduce<PriceTier | null>((a, t) => (!a || t.priceFen < a.priceFen ? t : a), null) ?? null;
  return best && best.priceFen < p.priceFen ? best : null;
}

export interface ParsedProductUrl {
  platform: Platform;
  productId: string;
}

export interface ProductProvider {
  name: string;
  parseUrl(url: string): ParsedProductUrl | null;
  getProduct(platform: Platform, productId: string): Promise<Product>;
  searchByImage(image: { url?: string; base64?: string }): Promise<ProductSummary[]>;
  searchByText(query: string, opts?: { platform?: Platform }): Promise<ProductSummary[]>;
}

export class ProductNotFoundError extends Error {
  constructor(
    readonly platform: Platform,
    readonly productId: string,
  ) {
    super(`Product ${platform}:${productId} not found`);
    this.name = "ProductNotFoundError";
  }
}
