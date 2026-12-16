import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import type { Product, Variant } from "@/lib/catalog/types";
import { db, schema } from "@/lib/db";

export async function listOrders(userId: string) {
  const rows = await db
    .select({ order: schema.orders, itemCount: db.$count(schema.orderItems, eq(schema.orderItems.orderId, schema.orders.id)) })
    .from(schema.orders)
    .where(eq(schema.orders.userId, userId))
    .orderBy(desc(schema.orders.createdAt));
  return rows;
}

export type OrderItemView = {
  id: string;
  status: string;
  quantity: number;
  product: Product & { selectedVariant: Variant };
};

/** Full order for its owner (null if it isn't theirs). */
export async function getOrderForUser(userId: string, orderId: string) {
  const [order] = await db.select().from(schema.orders).where(and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId))).limit(1);
  if (!order) return null;
  const [items, events, payments, pickup, address] = await Promise.all([
    db
      .select({ id: schema.orderItems.id, status: schema.orderItems.status, quantity: schema.quoteItems.quantity, product: schema.quoteItems.productSnapshot })
      .from(schema.orderItems)
      .innerJoin(schema.quoteItems, eq(schema.quoteItems.id, schema.orderItems.quoteItemId))
      .where(eq(schema.orderItems.orderId, orderId)),
    db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, orderId)).orderBy(asc(schema.orderEvents.createdAt)),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).orderBy(desc(schema.payments.createdAt)),
    order.pickupLocationId ? db.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, order.pickupLocationId)) : Promise.resolve([]),
    order.addressId ? db.select().from(schema.addresses).where(eq(schema.addresses.id, order.addressId)) : Promise.resolve([]),
  ]);
  return { order, items: items as OrderItemView[], events, payments, pickup: pickup[0] ?? null, address: address[0] ?? null };
}
