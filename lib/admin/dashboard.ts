import "server-only";
import { and, count, desc, eq, gte, inArray, lt, sql, sum } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { OrderStatus } from "@/lib/orders/state-machine";

/** How long an order may sit in a status before it shows as stuck (hours). */
export const STUCK_AFTER_HOURS: Partial<Record<OrderStatus, number>> = {
  PAID: 24,
  PURCHASING: 72,
  PURCHASED: 7 * 24,
  AT_CHINA_WAREHOUSE: 3 * 24,
  QC_DONE: 7 * 24,
  IN_BATCH: 10 * 24,
  SHIPPED: 30 * 24,
  ARRIVED_GHANA: 5 * 24,
  CUSTOMS_CLEARED: 3 * 24,
  READY_FOR_PICKUP: 14 * 24,
  OUT_FOR_DELIVERY: 2 * 24,
  ON_HOLD: 3 * 24,
  PROBLEM: 24,
  REFUND_PENDING: 3 * 24,
};

/** Start of today in Accra (UTC+0, no DST). */
export function startOfToday(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function dashboardStats(now = new Date()) {
  const today = startOfToday(now);
  const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
  const [[ordersToday], [revenueToday], [failures], stuck] = await Promise.all([
    db.select({ n: count() }).from(schema.orders).where(gte(schema.orders.paidAt, today)),
    db
      .select({ total: sum(schema.payments.amountMinor) })
      .from(schema.payments)
      .where(and(eq(schema.payments.status, "success"), gte(schema.payments.paidAt, today))),
    db
      .select({ n: count() })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.channel, "whatsapp"), eq(schema.notifications.status, "failed"), gte(schema.notifications.createdAt, dayAgo))),
    stuckOrders(now),
  ]);
  return { ordersToday: ordersToday!.n, revenueTodayMinor: Number(revenueToday!.total ?? 0), whatsappFailures24h: failures!.n, stuck };
}

/** Orders whose last status change is older than the threshold for that status. */
export async function stuckOrders(now = new Date()) {
  const statuses = Object.keys(STUCK_AFTER_HOURS) as OrderStatus[];
  // Qualified by hand: drizzle renders bare column names inside a raw subquery.
  const lastChange = sql<Date>`(select max(e.created_at) from ${schema.orderEvents} e where e.order_id = "orders"."id" and e.to_status = "orders"."status")`;
  const rows = await db
    .select({ id: schema.orders.id, number: schema.orders.number, status: schema.orders.status, since: lastChange })
    .from(schema.orders)
    .where(and(inArray(schema.orders.status, statuses), lt(schema.orders.updatedAt, now)))
    .orderBy(desc(schema.orders.updatedAt))
    .limit(500);
  return rows
    .map((r) => ({ ...r, since: r.since ? new Date(r.since) : null }))
    .filter((r) => r.since && now.getTime() - r.since.getTime() > STUCK_AFTER_HOURS[r.status]! * 3600 * 1000)
    .map((r) => ({ ...r, hours: Math.floor((now.getTime() - r.since!.getTime()) / 3600_000) }))
    .sort((a, b) => b.hours - a.hours);
}
