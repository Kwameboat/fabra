import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import type { Product, Variant } from "@/lib/catalog/types";
import { db, schema } from "@/lib/db";
import { getStorage } from "@/lib/storage";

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
  const [items, events, payments, pickup, address, photos, refunds] = await Promise.all([
    db
      .select({ id: schema.orderItems.id, status: schema.orderItems.status, quantity: schema.quoteItems.quantity, product: schema.quoteItems.productSnapshot })
      .from(schema.orderItems)
      .innerJoin(schema.quoteItems, eq(schema.quoteItems.id, schema.orderItems.quoteItemId))
      .where(eq(schema.orderItems.orderId, orderId)),
    db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, orderId)).orderBy(asc(schema.orderEvents.createdAt)),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).orderBy(desc(schema.payments.createdAt)),
    order.pickupLocationId ? db.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, order.pickupLocationId)) : Promise.resolve([]),
    order.addressId ? db.select().from(schema.addresses).where(eq(schema.addresses.id, order.addressId)) : Promise.resolve([]),
    db.select().from(schema.qcPhotos).where(eq(schema.qcPhotos.orderId, orderId)).orderBy(asc(schema.qcPhotos.createdAt)),
    db
      .select({ id: schema.refunds.id, amountMinor: schema.refunds.amountMinor, status: schema.refunds.status, raw: schema.refunds.raw, createdAt: schema.refunds.createdAt })
      .from(schema.refunds)
      .where(eq(schema.refunds.orderId, orderId))
      .orderBy(asc(schema.refunds.createdAt)),
  ]);
  const storage = getStorage();
  const qcPhotos = await Promise.all(photos.map(async (p) => ({ id: p.id, orderItemId: p.orderItemId, url: await storage.signedUrl("qc-photos", p.storagePath, 3600) })));
  return { order, items: items as OrderItemView[], events, payments, pickup: pickup[0] ?? null, address: address[0] ?? null, qcPhotos, refunds: refunds.map((r) => ({ ...r, toCredit: (r.raw as { method?: string } | null)?.method === "credit" })) };
}
