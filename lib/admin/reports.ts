import "server-only";
import { and, asc, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { convertMinor } from "@/lib/fx/decimal";
import { orderNumberLabel } from "@/lib/payments/reference";
import type { QuoteLine } from "@/lib/pricing/types";

export interface DateRange {
  from: Date;
  /** Exclusive. */
  to: Date;
}

/** "2026-12-01".."2026-12-31" (inclusive) in Ghana time (UTC+0) → a range; defaults to the last 30 days. */
export function parseRange(from?: string, to?: string, now = new Date()): DateRange & { fromText: string; toText: string } {
  const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const end = day(to) ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = day(from) ?? new Date(end.getTime() - 29 * 86_400_000);
  const toExclusive = new Date(end.getTime() + 86_400_000);
  return { from: start, to: toExclusive, fromText: start.toISOString().slice(0, 10), toText: end.toISOString().slice(0, 10) };
}

export interface MarginRow {
  orderId: string;
  order: string;
  status: string;
  paidAt: Date;
  method: string;
  paidMinor: number;
  refundedMinor: number;
  quotedGoodsMinor: number;
  actualGoodsMinor: number | null;
  serviceFeeMinor: number;
  otherCostsMinor: number;
  marginMinor: number;
}

/**
 * Margin per paid order: money received (payments incl. store credit used) minus refunds, minus
 * goods at actual purchase cost (CNY converted at the quote's base rate, without the FX margin)
 * when recorded, else as quoted, minus China delivery, freight, duty, Ghana delivery and payment
 * fees as quoted (actual forwarder/clearing costs aren't recorded yet). Balance payments count as
 * income. Rounding stays in the margin.
 */
export async function marginReport(range: DateRange): Promise<MarginRow[]> {
  const orders = await db
    .select({ o: schema.orders, q: schema.quotes })
    .from(schema.orders)
    .innerJoin(schema.quotes, sql`${schema.quotes.id} = ${schema.orders.quoteId}`)
    .where(and(isNotNull(schema.orders.paidAt), gte(schema.orders.paidAt, range.from), lt(schema.orders.paidAt, range.to)))
    .orderBy(asc(schema.orders.paidAt));
  if (!orders.length) return [];
  const ids = orders.map((r) => r.o.id);
  const [payments, refunds, purchases] = await Promise.all([
    db.select().from(schema.payments).where(and(inArray(schema.payments.orderId, ids), sql`${schema.payments.status} = 'success'`)),
    db.select().from(schema.refunds).where(and(inArray(schema.refunds.orderId, ids), sql`${schema.refunds.status} = 'processed'`)),
    db.select().from(schema.purchases).where(inArray(schema.purchases.orderId, ids)),
  ]);
  return orders.map(({ o, q }) => {
    const lines = q.lineItems as QuoteLine[];
    const line = (code: QuoteLine["code"]) => lines.filter((l) => l.code === code).reduce((s, l) => s + l.amountMinor, 0);
    const paidMinor = payments
      .filter((p) => p.orderId === o.id)
      .reduce((s, p) => s + p.amountMinor + (p.channel === "credit" ? 0 : ((p.raw as { creditAppliedMinor?: number } | null)?.creditAppliedMinor ?? 0)), 0);
    const refundedMinor = refunds.filter((r) => r.orderId === o.id).reduce((s, r) => s + r.amountMinor, 0);
    const bought = purchases.filter((p) => p.orderId === o.id);
    const rate = (q.fxRates as { CNY_GHS?: string }).CNY_GHS;
    const actualGoodsMinor = bought.length && rate ? bought.reduce((s, p) => s + convertMinor(p.actualCostMinor, rate), 0) : null;
    const quotedGoodsMinor = line("goods");
    const otherCostsMinor = line("china_delivery") + line("freight") + line("duty") + line("payment_fee") + o.deliveryFeeMinor;
    const marginMinor = paidMinor - refundedMinor - (actualGoodsMinor ?? quotedGoodsMinor) - otherCostsMinor;
    return {
      orderId: o.id,
      order: orderNumberLabel(o.number),
      status: o.status,
      paidAt: o.paidAt!,
      method: q.shippingMethod,
      paidMinor,
      refundedMinor,
      quotedGoodsMinor,
      actualGoodsMinor,
      serviceFeeMinor: line("service_fee"),
      otherCostsMinor,
      marginMinor,
    };
  });
}

export interface AiSpendRow {
  day: string;
  feature: string;
  model: string;
  calls: number;
  failures: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

/** AI usage per day, feature and model. */
export async function aiSpendReport(range: DateRange): Promise<AiSpendRow[]> {
  const rows = await db
    .select({
      day: sql<string>`to_char(${schema.aiUsage.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
      feature: schema.aiUsage.feature,
      model: schema.aiUsage.model,
      calls: sql<number>`count(*)::int`,
      failures: sql<number>`(count(*) filter (where not ${schema.aiUsage.success}))::int`,
      tokensIn: sql<number>`coalesce(sum(${schema.aiUsage.tokensIn}), 0)::int`,
      tokensOut: sql<number>`coalesce(sum(${schema.aiUsage.tokensOut}), 0)::int`,
      micro: sql<string>`coalesce(sum(${schema.aiUsage.costUsdMicro}), 0)`,
    })
    .from(schema.aiUsage)
    .where(and(gte(schema.aiUsage.createdAt, range.from), lt(schema.aiUsage.createdAt, range.to)))
    .groupBy(sql`1`, schema.aiUsage.feature, schema.aiUsage.model)
    .orderBy(sql`1 desc`, schema.aiUsage.feature);
  return rows.map((r) => ({ day: r.day, feature: r.feature, model: r.model, calls: r.calls, failures: r.failures, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: Number(r.micro) / 1_000_000 }));
}
