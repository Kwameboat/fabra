import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getProductCached } from "@/lib/catalog/service";
import { PLATFORM_LABELS, type Platform } from "@/lib/catalog/types";
import { validateLine } from "@/lib/catalog/variants";
import { db, schema } from "@/lib/db";

export const MAX_CART_LINES = 30;

export class CartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CartError";
  }
}

export interface CartSnapshot {
  titleEn: string;
  image: string | null;
  platformLabel: string;
  variantLabel: string;
  moq: number;
  /** Customer's own colour/size choice, for listings without an options list. */
  note?: string;
}

export async function listCart(userId: string) {
  const rows = await db.select().from(schema.cartItems).where(eq(schema.cartItems.userId, userId)).orderBy(asc(schema.cartItems.createdAt));
  return rows.map((r) => ({ ...r, snapshot: r.productSnapshot as CartSnapshot }));
}

export async function cartCount(userId: string): Promise<number> {
  return db.$count(schema.cartItems, eq(schema.cartItems.userId, userId));
}

/** Adds a product option to the cart (or adds to its quantity). Prices are worked out at quote time. */
export async function addToCart(userId: string, line: { platform: Platform; productId: string; skuId: string; quantity: number; note?: string }): Promise<void> {
  const product = await getProductCached(line.platform, line.productId);
  // Same option and same written choice → add to that line; a different choice gets its own line.
  const existing = (
    await db
      .select()
      .from(schema.cartItems)
      .where(and(eq(schema.cartItems.userId, userId), eq(schema.cartItems.platform, line.platform), eq(schema.cartItems.productId, line.productId), eq(schema.cartItems.skuId, line.skuId)))
  ).find((r) => ((r.productSnapshot as CartSnapshot).note ?? "") === (line.note ?? ""));
  const quantity = (existing?.quantity ?? 0) + line.quantity;
  const problem = validateLine(product, line.skuId, quantity);
  if (problem) throw new CartError(problem.message);

  if (existing) {
    await db.update(schema.cartItems).set({ quantity }).where(eq(schema.cartItems.id, existing.id));
    return;
  }
  if ((await cartCount(userId)) >= MAX_CART_LINES) throw new CartError(`Your cart can hold up to ${MAX_CART_LINES} items.`);
  const variant = product.variants.find((v) => v.skuId === line.skuId)!;
  const snapshot: CartSnapshot = {
    titleEn: product.titleEn,
    image: product.images[0] ?? null,
    platformLabel: PLATFORM_LABELS[product.platform],
    variantLabel: [...Object.values(variant.attributes), ...(line.note ? [`Your choice: ${line.note}`] : [])].join(" · "),
    moq: product.moq,
    ...(line.note ? { note: line.note } : {}),
  };
  await db.insert(schema.cartItems).values({ userId, platform: line.platform, productId: line.productId, skuId: line.skuId, quantity, productSnapshot: snapshot });
}

export async function setCartQuantity(userId: string, id: string, quantity: number): Promise<void> {
  if (quantity <= 0) return removeCartItem(userId, id);
  await db
    .update(schema.cartItems)
    .set({ quantity: Math.min(quantity, 100_000) })
    .where(and(eq(schema.cartItems.id, id), eq(schema.cartItems.userId, userId)));
}

export async function removeCartItem(userId: string, id: string): Promise<void> {
  await db.delete(schema.cartItems).where(and(eq(schema.cartItems.id, id), eq(schema.cartItems.userId, userId)));
}
