import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import type { Product, Variant } from "@/lib/catalog/types";
import { db, schema } from "@/lib/db";
import { afterCommit, runTx } from "@/lib/db/tx";
import { sanitizeImage } from "@/lib/images/sanitize";
import { publish } from "@/lib/jobs";
import { refundablePayments } from "@/lib/payments/refunds";
import { applyTransition, type Actor, type Order } from "@/lib/orders/service";
import { TransitionError, type OrderStatus } from "@/lib/orders/state-machine";
import { chinaWarehouse, getPartner, PartnerError, type PartnerName } from "@/lib/partners";
import { orderNumberLabel } from "@/lib/payments/reference";
import type { QuoteLine } from "@/lib/pricing/types";
import { getStorage } from "@/lib/storage";

export class AdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminError";
  }
}

const staff = (userId: string): Actor => ({ type: "staff", id: userId });

export interface OrderFilters {
  status?: OrderStatus;
  partner?: string;
  /** Order number (FB-100042 or 100042) or customer phone digits. */
  q?: string;
  page?: number;
}

export const PAGE_SIZE = 50;

export async function listAdminOrders(f: OrderFilters) {
  const where: SQL[] = [];
  if (f.status) where.push(eq(schema.orders.status, f.status));
  if (f.partner) where.push(eq(schema.orders.partner, f.partner));
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    const byNumber = /^(fb-?)?\d{4,}$/i.test(q) ? eq(schema.orders.number, Number(digits)) : undefined;
    const byPhone = digits.length >= 4 ? ilike(schema.users.phone, `%${digits.replace(/^0/, "")}%`) : undefined;
    const cond = or(...[byNumber, byPhone].filter((x): x is SQL => !!x));
    if (cond) where.push(cond);
  }
  const page = Math.max(1, f.page ?? 1);
  const rows = await db
    .select({
      id: schema.orders.id,
      number: schema.orders.number,
      status: schema.orders.status,
      partner: schema.orders.partner,
      totalMinor: schema.orders.totalMinor,
      balanceDueMinor: schema.orders.balanceDueMinor,
      deliveryMethod: schema.orders.deliveryMethod,
      createdAt: schema.orders.createdAt,
      updatedAt: schema.orders.updatedAt,
      phone: schema.users.phone,
      shippingMethod: schema.quotes.shippingMethod,
      itemCount: db.$count(schema.orderItems, eq(schema.orderItems.orderId, schema.orders.id)),
    })
    .from(schema.orders)
    .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId))
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(schema.orders.updatedAt))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, page };
}

export async function statusCounts() {
  const rows = await db.select({ status: schema.orders.status, n: count() }).from(schema.orders).groupBy(schema.orders.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<OrderStatus, number>>;
}

export async function getAdminOrder(id: string) {
  const [row] = await db
    .select({ order: schema.orders, customer: schema.users, quote: schema.quotes })
    .from(schema.orders)
    .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId))
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .where(eq(schema.orders.id, id));
  if (!row) return null;
  const [items, purchases, events, payments, photos, shipment, address, pickup, notifications, refunds] = await Promise.all([
    db
      .select({ item: schema.orderItems, quoteItem: schema.quoteItems })
      .from(schema.orderItems)
      .innerJoin(schema.quoteItems, eq(schema.quoteItems.id, schema.orderItems.quoteItemId))
      .where(eq(schema.orderItems.orderId, id))
      .orderBy(asc(schema.orderItems.createdAt)),
    db.select().from(schema.purchases).where(eq(schema.purchases.orderId, id)).orderBy(asc(schema.purchases.purchasedAt)),
    db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, id)).orderBy(desc(schema.orderEvents.createdAt)),
    db.select().from(schema.payments).where(eq(schema.payments.orderId, id)).orderBy(desc(schema.payments.createdAt)),
    db.select().from(schema.qcPhotos).where(eq(schema.qcPhotos.orderId, id)).orderBy(asc(schema.qcPhotos.createdAt)),
    db
      .select({ item: schema.shipmentItems, shipment: schema.shipments })
      .from(schema.shipmentItems)
      .innerJoin(schema.shipments, eq(schema.shipments.id, schema.shipmentItems.shipmentId))
      .where(eq(schema.shipmentItems.orderId, id)),
    row.order.addressId ? db.select().from(schema.addresses).where(eq(schema.addresses.id, row.order.addressId)) : Promise.resolve([]),
    row.order.pickupLocationId ? db.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, row.order.pickupLocationId)) : Promise.resolve([]),
    db
      .select({ id: schema.notifications.id, template: schema.notifications.template, status: schema.notifications.status, error: schema.notifications.error, createdAt: schema.notifications.createdAt })
      .from(schema.notifications)
      .where(eq(schema.notifications.orderId, id))
      .orderBy(desc(schema.notifications.createdAt)),
    db.select().from(schema.refunds).where(eq(schema.refunds.orderId, id)).orderBy(asc(schema.refunds.createdAt)),
  ]);
  const storage = getStorage();
  const photoViews = await Promise.all(photos.map(async (p) => ({ ...p, url: await storage.signedUrl("qc-photos", p.storagePath, 3600) })));
  return {
    ...row,
    label: orderNumberLabel(row.order.number),
    lines: row.quote.lineItems as QuoteLine[],
    items: items.map(({ item, quoteItem }) => ({
      ...item,
      quoteItem,
      product: quoteItem.productSnapshot as Product & { selectedVariant: Variant; platformLabel?: string },
      purchases: purchases.filter((p) => p.orderItemId === item.id),
    })),
    events,
    payments,
    photos: photoViews,
    shipment: shipment[0] ?? null,
    address: address[0] ?? null,
    pickup: pickup[0] ?? null,
    notifications,
    refunds,
    refundable: await refundablePayments(id),
  };
}

async function lockOrder(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], orderId: string): Promise<Order> {
  const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).for("update");
  if (!order) throw new AdminError("Order not found");
  return order;
}

/** Applies one status to many orders; each succeeds or fails on its own. */
export async function bulkTransition(orderIds: string[], to: OrderStatus, userId: string, note?: string) {
  const results: { orderId: string; ok: boolean; error?: string }[] = [];
  for (const orderId of orderIds) {
    try {
      await runTx(async (tx) => applyTransition(tx, await lockOrder(tx, orderId), to, staff(userId), note || undefined));
      results.push({ orderId, ok: true });
    } catch (err) {
      results.push({ orderId, ok: false, error: err instanceof TransitionError || err instanceof AdminError ? err.message : "Unexpected error" });
    }
  }
  return results;
}

export async function addOrderNote(orderId: string, userId: string, note: string) {
  const text = note.trim();
  if (!text) throw new AdminError("Write a note first.");
  await runTx(async (tx) => {
    const order = await lockOrder(tx, orderId);
    await tx.insert(schema.orderEvents).values({ orderId, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: userId, note: text.slice(0, 2000) });
  });
}

type ItemStatus = (typeof schema.orderItemStatus.enumValues)[number];

export async function setItemStatus(orderItemId: string, status: ItemStatus, userId: string, note?: string) {
  await runTx(async (tx) => {
    const [item] = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.id, orderItemId)).for("update");
    if (!item) throw new AdminError("Item not found");
    const order = await lockOrder(tx, item.orderId);
    await tx.update(schema.orderItems).set({ status, note: note?.trim() || item.note, updatedAt: new Date() }).where(eq(schema.orderItems.id, orderItemId));
    await tx.insert(schema.orderEvents).values({ orderId: order.id, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: userId, note: `Item marked ${status.replace(/_/g, " ")}${note?.trim() ? `: ${note.trim()}` : ""}` });
  });
}

/** Records what we actually paid the seller (CNY fen) and marks the item bought. */
export async function recordPurchase(orderItemId: string, actualCostFen: number, sellerOrderNo: string | null, userId: string) {
  if (!Number.isSafeInteger(actualCostFen) || actualCostFen <= 0) throw new AdminError("Enter the amount paid to the seller.");
  await runTx(async (tx) => {
    const [item] = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.id, orderItemId)).for("update");
    if (!item) throw new AdminError("Item not found");
    const order = await lockOrder(tx, item.orderId);
    await tx.insert(schema.purchases).values({ orderId: order.id, orderItemId, actualCostMinor: actualCostFen, currency: "CNY", sellerOrderNo: sellerOrderNo?.trim() || null, purchasedBy: userId });
    await tx.update(schema.orderItems).set({ status: "purchased", updatedAt: new Date() }).where(eq(schema.orderItems.id, orderItemId));
    await tx.insert(schema.orderEvents).values({ orderId: order.id, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: userId, note: `Bought item for ¥${(actualCostFen / 100).toFixed(2)}${sellerOrderNo ? ` (seller order ${sellerOrderNo})` : ""}` });
  });
}

export async function addQcPhoto(orderId: string, orderItemId: string | null, file: Buffer, userId: string) {
  const [order] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!order) throw new AdminError("Order not found");
  if (orderItemId) {
    const [item] = await db.select({ id: schema.orderItems.id }).from(schema.orderItems).where(and(eq(schema.orderItems.id, orderItemId), eq(schema.orderItems.orderId, orderId)));
    if (!item) throw new AdminError("Item not found on this order");
  }
  const img = await sanitizeImage(file);
  const storagePath = `orders/${orderId}/${randomUUID()}.webp`;
  await getStorage().upload("qc-photos", storagePath, img.bytes, img.contentType);
  await db.insert(schema.qcPhotos).values({ orderId, orderItemId, storagePath, uploadedBy: userId });
}

export async function setOrderPartner(orderId: string, partner: PartnerName, userId: string) {
  const [current] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!current) throw new AdminError("Order not found");
  if (current.partner === partner) return;
  let partnerOrderId: string | null = null;
  let partnerNote: string | undefined;
  if (partner !== "manual") {
    if (current.partnerOrderId) throw new AdminError(`This order was already sent to ${current.partner} (${current.partnerOrderId}). Cancel it there first.`);
    const items = await db
      .select({ q: schema.quoteItems })
      .from(schema.orderItems)
      .innerJoin(schema.quoteItems, eq(schema.quoteItems.id, schema.orderItems.quoteItemId))
      .where(eq(schema.orderItems.orderId, orderId));
    const [quote] = await db.select({ m: schema.quotes.shippingMethod }).from(schema.quotes).where(eq(schema.quotes.id, current.quoteId));
    try {
      ({ partnerOrderId, note: partnerNote } = await getPartner(partner).submitOrder({
        orderId,
        orderNumber: orderNumberLabel(current.number),
        shippingMethod: quote!.m,
        warehouse: chinaWarehouse(),
        lines: items.map(({ q }) => {
          const p = q.productSnapshot as Product;
          if (q.currency !== "CNY") throw new PartnerError("Only items priced in CNY can be sent to a buying partner.");
          return { platform: q.platform, productId: q.productId, skuId: q.skuId, quantity: q.quantity, title: p.titleEn, sourceUrl: p.sourceUrl, unitPriceFen: q.unitPriceMinor };
        }),
      }));
    } catch (err) {
      if (err instanceof PartnerError) throw new AdminError(err.message);
      throw err;
    }
  }
  await runTx(async (tx) => {
    const order = await lockOrder(tx, orderId);
    await tx.update(schema.orders).set({ partner, partnerOrderId: partnerOrderId ?? order.partnerOrderId, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
    await tx.insert(schema.orderEvents).values({ orderId, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: userId, note: `Purchasing partner set to ${partner}${partnerOrderId ? ` (${partnerOrderId})` : ""}${partnerNote ? `. ${partnerNote}` : ""}` });
  });
}

/** Manually sets the outstanding balance (e.g. seller price rose). 0 clears it. Payment links arrive in M7. */
export async function setBalanceDue(orderId: string, amountMinor: number, reason: string, userId: string) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new AdminError("Enter a valid amount.");
  if (!reason.trim()) throw new AdminError("Say why the balance changed.");
  await runTx(async (tx) => {
    const order = await lockOrder(tx, orderId);
    await tx.update(schema.orders).set({ balanceDueMinor: amountMinor, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
    if (amountMinor > order.balanceDueMinor) afterCommit(tx, () => publish("order/balance.raised", { orderId, amountMinor, reason: reason.trim() }));
    await tx.insert(schema.orderEvents).values({ orderId, fromStatus: order.status, toStatus: order.status, actorType: "staff", actorId: userId, note: `Balance due set to GH₵${(amountMinor / 100).toFixed(2)}: ${reason.trim()}` });
  });
}

/** Orders by id that exist, for bulk forms. */
export async function existingOrderIds(ids: string[]) {
  if (!ids.length) return [];
  return (await db.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((r) => r.id);
}
