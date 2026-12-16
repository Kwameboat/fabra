import "server-only";
import { and, eq, gt, isNotNull, lt, lte, sql } from "drizzle-orm";
import { syncForwarderSheet } from "@/lib/admin/shipping";
import { checkDutySources } from "@/lib/duty/watch";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { FX_PAIRS, type FxPair } from "@/lib/fx/types";
import { getFxProvider } from "@/lib/fx/service";
import { logger } from "@/lib/logger";
import { formatMoney } from "@/lib/money";
import { queueWhatsApp, deliverWhatsApp, markNotificationFailed } from "@/lib/notifications/whatsapp";
import { transitionOrder } from "@/lib/orders/service";
import { TransitionError } from "@/lib/orders/state-machine";

/** Reminder goes out when a quote has this long left. */
export const QUOTE_REMINDER_MS = 2 * 60 * 60 * 1000;
/** Unpaid orders are cancelled this long after their quote expires (a payment may be in flight). */
export const UNPAID_GRACE_MS = 30 * 60 * 1000;
/** A manual FX rate blocks the hourly refresh for this long. */
export const MANUAL_FX_HOLD_MS = 24 * 60 * 60 * 1000;

export interface QuoteSweepResult {
  reminded: number;
  expired: number;
  cancelled: number;
}

/**
 * Runs every 15 minutes: reminds customers about quotes expiring within 2 hours (once per
 * quote), marks expired quotes, and cancels orders still awaiting payment after the grace period.
 */
export async function sweepQuotes(now = new Date()): Promise<QuoteSweepResult> {
  // 1. Reminders: signed-in owners only, quotes that had more than 2 hours to live, one per quote.
  const due = await db
    .select({ id: schema.quotes.id, userId: schema.quotes.userId, totalMinor: schema.quotes.totalMinor })
    .from(schema.quotes)
    .where(
      and(
        eq(schema.quotes.status, "active"),
        isNotNull(schema.quotes.userId),
        gt(schema.quotes.expiresAt, now),
        lte(schema.quotes.expiresAt, new Date(now.getTime() + QUOTE_REMINDER_MS)),
        lt(schema.quotes.createdAt, sql`${schema.quotes.expiresAt} - interval '2 hours'`),
        sql`not exists (select 1 from ${schema.notifications} n where n.template = 'quote_expiring' and n.params->>'quoteId' = ${schema.quotes.id}::text)`,
      ),
    );
  let reminded = 0;
  for (const q of due) {
    const id = await queueWhatsApp({
      userId: q.userId!,
      template: "quote_expiring",
      params: { amount: formatMoney(q.totalMinor) },
      buttonUrlSuffix: `checkout/${q.id}`,
      meta: { quoteId: q.id },
    });
    if (!id) continue;
    reminded++;
    try {
      await deliverWhatsApp(id);
    } catch (err) {
      await markNotificationFailed(id, (err as Error).message);
    }
  }

  // 2. Expire quotes. A payment already in flight still lands: confirmPayment doesn't need an active quote.
  const expired = await db
    .update(schema.quotes)
    .set({ status: "expired" })
    .where(and(eq(schema.quotes.status, "active"), lte(schema.quotes.expiresAt, now)))
    .returning({ id: schema.quotes.id });

  // 3. Cancel unpaid orders whose quote expired more than the grace period ago.
  const stale = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .innerJoin(schema.quotes, eq(schema.quotes.id, schema.orders.quoteId))
    .where(and(eq(schema.orders.status, "AWAITING_PAYMENT"), lt(schema.quotes.expiresAt, new Date(now.getTime() - UNPAID_GRACE_MS))));
  let cancelled = 0;
  for (const o of stale) {
    try {
      await transitionOrder(o.id, "CANCELLED", { type: "system" }, "Not paid before the quote expired");
      cancelled++;
    } catch (err) {
      // Paid in the meantime (the transition is no longer allowed): leave it.
      if (err instanceof TransitionError) continue;
      logger.error({ orderId: o.id, err: (err as Error).message }, "could not cancel unpaid order");
    }
  }
  const result = { reminded, expired: expired.length, cancelled };
  if (reminded || expired.length || cancelled) logger.info(result, "quote sweep");
  return result;
}

/**
 * Hourly FX refresh. Pairs with a manual rate set in the last 24 hours are left alone so a
 * staff override isn't overwritten by the next fetch.
 */
export async function refreshFxHourly(now = new Date()): Promise<{ stored: FxPair[]; held: FxPair[] }> {
  const recentManual = await db
    .select({ base: schema.fxRates.base, quote: schema.fxRates.quote })
    .from(schema.fxRates)
    .where(and(eq(schema.fxRates.source, "manual"), gt(schema.fxRates.fetchedAt, new Date(now.getTime() - MANUAL_FX_HOLD_MS))));
  const held = FX_PAIRS.filter((p) => recentManual.some((r) => `${r.base}_${r.quote}` === p));
  const toStore = FX_PAIRS.filter((p) => !held.includes(p));
  if (!toStore.length) return { stored: [], held };
  const provider = getFxProvider();
  const rates = await provider.fetchRates();
  const source = provider.name === "mock" ? "mock" : "provider";
  await db.insert(schema.fxRates).values(
    toStore.map((pair) => {
      const [base, quote] = pair.split("_") as [string, string];
      return { base, quote, rate: rates[pair], source } as const;
    }),
  );
  logger.info({ stored: toStore, held }, "hourly FX refresh");
  return { stored: toStore, held };
}


/** Daily: pulls the partner forwarder's rate sheet into rate cards (when FORWARDER_SHEET_URL is set). */
export async function syncForwarderSheetDaily(): Promise<{ skipped: true } | { added: number; updated: number; deactivated: number }> {
  const e = env();
  if (!e.FORWARDER_SHEET_URL || !e.FORWARDER_SHEET_NAME) return { skipped: true };
  const result = await syncForwarderSheet({ url: e.FORWARDER_SHEET_URL, forwarder: e.FORWARDER_SHEET_NAME }, null);
  logger.info({ forwarder: e.FORWARDER_SHEET_NAME, ...result }, "forwarder rate sheet synced");
  return result;
}

/** Daily: reads the official GRA pages and turns any rate change into a proposal for staff to approve. */
export async function checkDutySourcesDaily() {
  return checkDutySources();
}
