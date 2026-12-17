import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { transitionOrder } from "@/lib/orders/service";
import { mapElimStatus } from "./elim";
import { getPartner } from "./index";

const MAX_SKEW_S = 300;

/** X-Elim-Signature = "sha256=" + HMAC-SHA256(secret, `${X-Elim-Timestamp}.${raw body}`). */
export function verifyElimSignature(raw: string, signature: string | null, timestamp: string | null, secret: string, now = Date.now()): boolean {
  if (!secret || !signature?.startsWith("sha256=") || !timestamp || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_SKEW_S) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex"));
  const given = Buffer.from(signature.slice(7));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const eventSchema = z.object({
  id: z.string(),
  event: z.string(),
  data: z
    .object({
      test: z.boolean().optional(),
      order: z.object({ id: z.string(), status: z.string().nullish(), payment_status: z.string().nullish(), updated_at: z.string().nullish() }).loose().optional(),
    })
    .loose(),
});

export interface ElimWebhookResult {
  status: number;
  body: { ok: boolean; result?: string; error?: string };
}

/**
 * Elim order/payment updates. Recorded once per event id; the matching FaBraH order gets a timeline
 * note, and when every marketplace order is paid the order moves to Purchased (customer gets the
 * usual WhatsApp update). Problems are only noted: staff decide what to do.
 */
export async function handleElimWebhook(raw: string, headers: { signature: string | null; timestamp: string | null }): Promise<ElimWebhookResult> {
  if (!verifyElimSignature(raw, headers.signature, headers.timestamp, env().ELIM_WEBHOOK_SECRET)) return { status: 401, body: { ok: false, error: "invalid signature" } };
  let event: z.infer<typeof eventSchema>;
  try {
    event = eventSchema.parse(JSON.parse(raw));
  } catch {
    return { status: 400, body: { ok: false, error: "invalid payload" } };
  }
  const elimOrder = event.data.order;
  if (event.data.test || !elimOrder) return { status: 200, body: { ok: true, result: "test" } };

  await db.insert(schema.webhookEvents).values({ provider: "elim", eventId: event.id, payload: event }).onConflictDoNothing();
  const [row] = await db.select().from(schema.webhookEvents).where(and(eq(schema.webhookEvents.provider, "elim"), eq(schema.webhookEvents.eventId, event.id)));
  if (row?.processedAt) return { status: 200, body: { ok: true, result: "duplicate" } };

  try {
    const result = await applyElimUpdate(elimOrder.id, elimOrder.status ?? null, elimOrder.payment_status ?? null);
    await db.update(schema.webhookEvents).set({ processedAt: new Date() }).where(eq(schema.webhookEvents.id, row!.id));
    return { status: 200, body: { ok: true, result } };
  } catch (err) {
    logger.error({ err: (err as Error).message, event: event.id }, "elim webhook failed");
    return { status: 500, body: { ok: false, error: "processing failed" } };
  }
}

async function applyElimUpdate(elimOrderId: string, status: string | null, paymentStatus: string | null): Promise<string> {
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.partner, "elim"), sql`',' || ${schema.orders.partnerOrderId} || ',' like ${`%,${elimOrderId},%`}`));
  if (!order) return "unknown order";
  const mapped = mapElimStatus(status, paymentStatus);
  await db.insert(schema.orderEvents).values({
    orderId: order.id,
    fromStatus: order.status,
    toStatus: order.status,
    actorType: "partner",
    actorId: "elim",
    note: `Elim ${elimOrderId}: ${status ?? "unknown"}${paymentStatus ? ` (payment ${paymentStatus})` : ""}${mapped === "problem" ? ". Needs attention." : ""}`,
  });
  if (mapped !== "purchased" && mapped !== "at_warehouse") return `noted ${mapped}`;
  // Several marketplace orders: only move on when all of them are bought.
  const ids = order.partnerOrderId!.split(",").filter(Boolean);
  const overall = ids.length > 1 ? await getPartner("elim").getStatus(order.partnerOrderId!) : mapped;
  if (overall !== "purchased" && overall !== "at_warehouse") return `waiting (${overall})`;
  const actor = { type: "partner" as const, id: "elim" };
  if (order.status === "PAID") await transitionOrder(order.id, "PURCHASING", actor, "Sent to Elim");
  if (order.status === "PAID" || order.status === "PURCHASING") {
    await transitionOrder(order.id, "PURCHASED", actor, "Elim bought every item");
    return "purchased";
  }
  return `noted ${mapped}`;
}
