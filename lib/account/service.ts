import "server-only";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { TERMINAL } from "@/lib/orders/state-machine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Everything we hold about a customer, as JSON (Data Protection Act 2012, right of access). */
export async function exportUserData(userId: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  const orders = await db.select().from(schema.orders).where(eq(schema.orders.userId, userId));
  const orderIds = orders.map((o) => o.id);
  const byOrder = <T>(q: Promise<T[]>) => (orderIds.length ? q : Promise.resolve([] as T[]));
  const [addresses, cart, quotes, quoteRequests, events, payments, notifications] = await Promise.all([
    db.select().from(schema.addresses).where(eq(schema.addresses.userId, userId)),
    db.select().from(schema.cartItems).where(eq(schema.cartItems.userId, userId)),
    db.select().from(schema.quotes).where(eq(schema.quotes.userId, userId)),
    db.select().from(schema.quoteRequests).where(eq(schema.quoteRequests.userId, userId)),
    byOrder(db.select().from(schema.orderEvents).where(inArray(schema.orderEvents.orderId, orderIds))),
    byOrder(
      db
        .select({ reference: schema.payments.reference, orderId: schema.payments.orderId, kind: schema.payments.kind, amountMinor: schema.payments.amountMinor, currency: schema.payments.currency, status: schema.payments.status, channel: schema.payments.channel, paidAt: schema.payments.paidAt })
        .from(schema.payments)
        .where(inArray(schema.payments.orderId, orderIds)),
    ),
    db
      .select({ template: schema.notifications.template, channel: schema.notifications.channel, status: schema.notifications.status, createdAt: schema.notifications.createdAt })
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, userId)),
  ]);
  return { exportedAt: new Date().toISOString(), profile: user, addresses, cart, quoteRequests, quotes, orders, orderEvents: events, payments, notifications };
}

export class AccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountError";
  }
}

/** Orders that block deletion: paid and still moving (we owe the customer goods or money). */
const OPEN = [...TERMINAL, "QUOTED", "AWAITING_PAYMENT"] as const;

/**
 * Deletes a customer account. Order and payment records are kept (tax/accounting), but the profile
 * is anonymised, addresses not used by an order are removed, and the Supabase Auth user is
 * soft-deleted so the phone number is released. Unpaid orders are cancelled.
 */
export async function deleteAccount(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const open = await tx
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(and(eq(schema.orders.userId, userId), notInArray(schema.orders.status, [...OPEN])))
      .limit(1);
    if (open.length) throw new AccountError("You have orders in progress. You can delete your account once they're delivered or refunded.");

    const unpaid = await tx
      .update(schema.orders)
      .set({ status: "CANCELLED", updatedAt: new Date() })
      .where(and(eq(schema.orders.userId, userId), inArray(schema.orders.status, ["QUOTED", "AWAITING_PAYMENT"])))
      .returning({ id: schema.orders.id });
    if (unpaid.length) {
      await tx.insert(schema.orderEvents).values(unpaid.map((o) => ({ orderId: o.id, fromStatus: "AWAITING_PAYMENT" as const, toStatus: "CANCELLED" as const, actorType: "customer" as const, actorId: userId, note: "Account deleted" })));
    }

    await tx.delete(schema.cartItems).where(eq(schema.cartItems.userId, userId));
    const used = await tx.select({ id: schema.orders.addressId }).from(schema.orders).where(eq(schema.orders.userId, userId));
    const keep = used.map((u) => u.id).filter((x): x is string => !!x);
    await tx.delete(schema.addresses).where(and(eq(schema.addresses.userId, userId), keep.length ? notInArray(schema.addresses.id, keep) : undefined));
    if (keep.length) {
      await tx.update(schema.addresses).set({ label: null, area: null, landmark: null, gpsCode: null, phone: "deleted" }).where(inArray(schema.addresses.id, keep));
    }
    await tx
      .update(schema.users)
      .set({ phone: `deleted:${userId}`, name: null, email: null, whatsappOptIn: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.users.id, userId));
  });

  const admin = createSupabaseAdminClient();
  if (!admin) {
    logger.warn({ userId }, "no service role key: auth user not deleted");
    return;
  }
  const { error } = await admin.auth.admin.deleteUser(userId, true);
  if (error) logger.error({ userId, err: error.message }, "auth soft-delete failed");
}
