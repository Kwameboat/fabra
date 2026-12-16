import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { parseInbound, recordInbound, type InboundMessage } from "./inbound";
import { MOCK_WHATSAPP_APP_SECRET, MOCK_WHATSAPP_VERIFY_TOKEN, verifyMetaSignature } from "./signature";

export function whatsappSecrets() {
  const e = env();
  return e.WHATSAPP_MODE === "live"
    ? { appSecret: e.WHATSAPP_APP_SECRET, verifyToken: e.WHATSAPP_VERIFY_TOKEN }
    : { appSecret: e.WHATSAPP_APP_SECRET || MOCK_WHATSAPP_APP_SECRET, verifyToken: e.WHATSAPP_VERIFY_TOKEN || MOCK_WHATSAPP_VERIFY_TOKEN };
}

/** GET handshake: Meta sends hub.mode=subscribe, hub.verify_token and hub.challenge. */
export function verifySubscription(params: URLSearchParams): string | null {
  const { verifyToken } = whatsappSecrets();
  if (!verifyToken) return null;
  return params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === verifyToken ? params.get("hub.challenge") : null;
}

const statusSchema = z.object({
  id: z.string(),
  status: z.enum(["sent", "delivered", "read", "failed"]).or(z.string()),
  errors: z.array(z.object({ code: z.number().optional(), title: z.string().optional(), message: z.string().optional() })).optional(),
});
const payloadSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          field: z.string(),
          value: z.object({ statuses: z.array(statusSchema).optional(), messages: z.array(z.object({ id: z.string(), from: z.string(), type: z.string() }).loose()).optional() }).loose(),
        }),
      ),
    }),
  ),
});

type Delivery = "sent" | "delivered" | "read" | "failed";
/** Statuses that may be replaced by each incoming status (updates only move forward). */
const FROM: Record<Delivery, Array<"queued" | "sent" | "delivered">> = {
  sent: ["queued"],
  delivered: ["queued", "sent"],
  read: ["queued", "sent", "delivered"],
  failed: ["queued", "sent"],
};

export interface WhatsAppWebhookResult {
  status: number;
  body: { ok: boolean; updated?: number; inbound?: number; error?: string };
  /** New inbound messages (stored, not yet answered). The caller publishes a job for each. */
  inboundIds?: string[];
}

/** Verifies the signature and applies message status updates. Re-deliveries are harmless. */
export async function handleWhatsAppWebhook(raw: string, signature: string | null): Promise<WhatsAppWebhookResult> {
  const { appSecret } = whatsappSecrets();
  if (!verifyMetaSignature(raw, signature, appSecret)) return { status: 401, body: { ok: false, error: "bad signature" } };
  let payload: z.infer<typeof payloadSchema>;
  try {
    payload = payloadSchema.parse(JSON.parse(raw));
  } catch {
    return { status: 400, body: { ok: false, error: "bad payload" } };
  }
  let updated = 0;
  let inbound = 0;
  const incoming: InboundMessage[] = [];
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      for (const s of change.value.statuses ?? []) {
        if (!(s.status in FROM)) continue;
        const status = s.status as Delivery;
        const error = status === "failed" ? (s.errors?.map((e) => e.title ?? e.message ?? String(e.code)).join("; ") || "failed") : undefined;
        const rows = await db
          .update(schema.notifications)
          .set({ status, ...(error ? { error: error.slice(0, 500) } : {}), updatedAt: new Date() })
          .where(and(eq(schema.notifications.providerMessageId, s.id), inArray(schema.notifications.status, FROM[status])))
          .returning({ id: schema.notifications.id });
        updated += rows.length;
      }
      for (const m of change.value.messages ?? []) {
        const parsed = parseInbound(m as Parameters<typeof parseInbound>[0]);
        if (parsed) incoming.push(parsed);
      }
    }
  }
  const inboundIds = await recordInbound(incoming);
  inbound = inboundIds.length;
  if (incoming.length) logger.info({ received: incoming.length, new: inbound }, "WhatsApp inbound messages");
  return { status: 200, body: { ok: true, updated, inbound }, inboundIds };
}
