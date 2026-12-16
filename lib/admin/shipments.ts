import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { loadPricingConfig, loadRateCardById } from "@/lib/config/pricing";
import { db, schema } from "@/lib/db";
import { afterCommit, runTx } from "@/lib/db/tx";
import { publish } from "@/lib/jobs";
import { formatMoney } from "@/lib/money";
import { applyTransition, type Actor, type Order, type Tx } from "@/lib/orders/service";
import { orderNumberLabel } from "@/lib/payments/reference";
import { freightBalance } from "@/lib/pricing/balance";
import type { QuoteLine } from "@/lib/pricing/types";
import { AdminError } from "./orders";

type Method = "air" | "sea";
const staff = (userId: string): Actor => ({ type: "staff", id: userId });

export async function createBatch(method: Method, carrier: string | null, now = new Date()) {
  const ymd = now.toISOString().slice(2, 10).replace(/-/g, "");
  const code = `${method === "air" ? "A" : "S"}${ymd}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const [row] = await db.insert(schema.shipments).values({ batchCode: code, method, carrier: carrier?.trim() || null }).returning();
  return row!;
}

export async function listBatches() {
  return db
    .select({ shipment: schema.shipments, orders: db.$count(schema.shipmentItems, eq(schema.shipmentItems.shipmentId, schema.shipments.id)) })
    .from(schema.shipments)
    .orderBy(desc(schema.shipments.createdAt))
    .limit(200);
}

export async function getBatch(id: string) {
  const [shipment] = await db.select().from(schema.shipments).where(eq(schema.shipments.id, id));
  if (!shipment) return null;
  const items = await db
    .select({ item: schema.shipmentItems, order: schema.orders, phone: schema.users.phone })
    .from(schema.shipmentItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.shipmentItems.orderId))
    .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId))
    .where(eq(schema.shipmentItems.shipmentId, id))
    .orderBy(asc(schema.shipmentItems.createdAt));
  // Orders ready to add: QC done, same shipping method, not in any batch.
  const ready = shipment.status === "open" ? await readyOrders(shipment.method) : [];
  return { shipment, items, ready };
}

async function readyOrders(method: Method) {
  const rows = await db
    .select({ id: schema.orders.id, number: schema.orders.number })
    .from(schema.orders)
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .leftJoin(schema.shipmentItems, eq(schema.shipmentItems.orderId, schema.orders.id))
    .where(and(eq(schema.orders.status, "QC_DONE"), eq(schema.quotes.shippingMethod, method), isNull(schema.shipmentItems.id)))
    .orderBy(asc(schema.orders.number));
  return rows.map((r) => ({ id: r.id, label: orderNumberLabel(r.number) }));
}

async function lockShipment(tx: Tx, id: string) {
  const [s] = await tx.select().from(schema.shipments).where(eq(schema.shipments.id, id)).for("update");
  if (!s) throw new AdminError("Batch not found");
  return s;
}
async function lockOrder(tx: Tx, id: string): Promise<Order> {
  const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, id)).for("update");
  if (!o) throw new AdminError("Order not found");
  return o;
}

export async function addOrderToBatch(shipmentId: string, orderId: string, userId: string) {
  await runTx(async (tx) => {
    const s = await lockShipment(tx, shipmentId);
    if (s.status !== "open") throw new AdminError("This batch has already shipped.");
    const order = await lockOrder(tx, orderId);
    const [quote] = await tx.select({ m: schema.quotes.shippingMethod }).from(schema.quotes).where(eq(schema.quotes.id, order.quoteId));
    if (quote!.m !== s.method) throw new AdminError(`This order ships by ${quote!.m}, the batch is ${s.method}.`);
    const [existing] = await tx.select({ id: schema.shipmentItems.id }).from(schema.shipmentItems).where(eq(schema.shipmentItems.orderId, orderId));
    if (existing) throw new AdminError("This order is already in a batch.");
    await tx.insert(schema.shipmentItems).values({ shipmentId, orderId });
    await applyTransition(tx, order, "IN_BATCH", staff(userId), `Added to batch ${s.batchCode}`);
  });
}

export async function removeOrderFromBatch(shipmentId: string, orderId: string, userId: string) {
  await runTx(async (tx) => {
    const s = await lockShipment(tx, shipmentId);
    if (s.status !== "open") throw new AdminError("This batch has already shipped.");
    const order = await lockOrder(tx, orderId);
    const [item] = await tx.select().from(schema.shipmentItems).where(eq(schema.shipmentItems.orderId, orderId));
    if (!item || item.shipmentId !== shipmentId) throw new AdminError("Order is not in this batch.");
    await tx.delete(schema.shipmentItems).where(eq(schema.shipmentItems.id, item.id));
    // Undo any freight balance this measurement raised; it is re-raised if the order is weighed again.
    const balanceDueMinor = Math.max(0, order.balanceDueMinor - item.balanceRaisedMinor);
    await applyTransition(tx, order, "QC_DONE", staff(userId), `Removed from batch ${s.batchCode}`, { balanceDueMinor });
  });
}

/**
 * Records the measured weight/volume for an order in a batch and adjusts its balance due:
 * the freight balance is recomputed from the quote's rate card and FX rate, and the order's
 * balance changes by the difference from what this measurement had raised before (idempotent).
 */
export async function recordMeasurement(shipmentItemId: string, weightKg: number, volumeCbm: number | null, userId: string) {
  if (!(weightKg > 0 && weightKg < 100_000)) throw new AdminError("Enter the weight in kg.");
  if (volumeCbm !== null && !(volumeCbm > 0 && volumeCbm < 1000)) throw new AdminError("Enter the volume in CBM.");
  const config = await loadPricingConfig();
  return runTx(async (tx) => {
    const [item] = await tx.select().from(schema.shipmentItems).where(eq(schema.shipmentItems.id, shipmentItemId)).for("update");
    if (!item) throw new AdminError("Batch item not found");
    const s = await lockShipment(tx, item.shipmentId);
    if (s.status !== "open") throw new AdminError("This batch has already shipped.");
    if (s.method === "sea" && volumeCbm === null) throw new AdminError("Sea freight needs the volume (CBM).");
    const order = await lockOrder(tx, item.orderId);
    const [quote] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, order.quoteId));
    const snap = quote!.pricingSnapshot as { rateCard: { id: string }; specialGoods?: boolean; chargeable: { value: number } };
    const card = await loadRateCardById(snap.rateCard.id);
    if (!card) throw new AdminError("The rate card this order was priced with no longer exists.");
    const freightLine = (quote!.lineItems as QuoteLine[]).find((l) => l.code === "freight");
    const result = freightBalance({
      card,
      method: quote!.shippingMethod,
      specialGoods: !!snap.specialGoods,
      quotedFreightMinor: freightLine?.amountMinor ?? 0,
      quotedChargeable: snap.chargeable.value,
      actual: { weightKg, volumeCbm },
      usdGhs: (quote!.fxRates as { USD_GHS: string }).USD_GHS,
      config,
    });
    const delta = result.balanceMinor - item.balanceRaisedMinor;
    await tx
      .update(schema.shipmentItems)
      .set({ weightKg: String(weightKg), volumeCbm: volumeCbm === null ? null : String(volumeCbm), balanceRaisedMinor: result.balanceMinor, measuredAt: new Date() })
      .where(eq(schema.shipmentItems.id, item.id));
    if (delta !== 0) {
      const balanceDueMinor = Math.max(0, order.balanceDueMinor + delta);
      await tx.update(schema.orders).set({ balanceDueMinor, updatedAt: new Date() }).where(eq(schema.orders.id, order.id));
      if (delta > 0) afterCommit(tx, () => publish("order/balance.raised", { orderId: order.id, amountMinor: balanceDueMinor, reason: "actual shipping weight" }));
    }
    const measured = `${weightKg} kg${volumeCbm !== null ? `, ${volumeCbm} CBM` : ""}`;
    await tx.insert(schema.orderEvents).values({
      orderId: order.id,
      fromStatus: order.status,
      toStatus: order.status,
      actorType: "staff",
      actorId: userId,
      note: result.balanceMinor > 0 ? `Weighed ${measured}: extra freight ${formatMoney(result.balanceMinor)} due` : `Weighed ${measured}: within the estimate`,
    });
    return result;
  });
}

export async function markBatchShipped(shipmentId: string, carrier: string | null, tracking: string | null, userId: string) {
  await runTx(async (tx) => {
    const s = await lockShipment(tx, shipmentId);
    if (s.status !== "open") throw new AdminError("This batch has already shipped.");
    const items = await tx.select().from(schema.shipmentItems).where(eq(schema.shipmentItems.shipmentId, shipmentId));
    if (!items.length) throw new AdminError("Add orders before shipping the batch.");
    if (items.some((i) => !i.measuredAt)) throw new AdminError("Weigh every order before shipping.");
    for (const i of items) {
      const order = await lockOrder(tx, i.orderId);
      if (order.status !== "IN_BATCH") throw new AdminError(`${orderNumberLabel(order.number)} is ${order.status}; remove it or resolve it first.`);
      await applyTransition(tx, order, "SHIPPED", staff(userId), `Shipped in batch ${s.batchCode}${tracking ? ` (${tracking})` : ""}`);
    }
    await tx
      .update(schema.shipments)
      .set({ status: "shipped", departedAt: new Date(), carrier: carrier?.trim() || s.carrier, tracking: tracking?.trim() || s.tracking })
      .where(eq(schema.shipments.id, shipmentId));
  });
}

export async function markBatchArrived(shipmentId: string, userId: string) {
  await runTx(async (tx) => {
    const s = await lockShipment(tx, shipmentId);
    if (s.status !== "shipped") throw new AdminError("Only a shipped batch can arrive.");
    const items = await tx.select().from(schema.shipmentItems).where(eq(schema.shipmentItems.shipmentId, shipmentId));
    for (const i of items) {
      const order = await lockOrder(tx, i.orderId);
      // Orders put on hold in transit stay as they are; staff resume them by hand.
      if (order.status === "SHIPPED") await applyTransition(tx, order, "ARRIVED_GHANA", staff(userId), `Batch ${s.batchCode} arrived in Ghana`);
    }
    await tx.update(schema.shipments).set({ status: "arrived", arrivedAt: new Date() }).where(eq(schema.shipments.id, shipmentId));
  });
}
