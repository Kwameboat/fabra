import "server-only";
import { balanceDueMessage, orderStatusMessage, refundIssuedMessage } from "@/lib/notifications/orders";
import { queueWhatsApp, queueWhatsAppToContact } from "@/lib/notifications/whatsapp";
import { leadQuoteMessage } from "@/lib/shipping/leads";
import type { JobEvents } from "./events";

/** Queues the WhatsApp update for a status change. Returns the notification id, if any. */
export async function queueStatusUpdate(data: JobEvents["order/status.changed"]): Promise<string | null> {
  const msg = await orderStatusMessage(data.orderId, data.to);
  return msg ? queueWhatsApp(msg) : null;
}

/** Queues the "balance due" WhatsApp update. */
export async function queueBalanceUpdate(data: JobEvents["order/balance.raised"]): Promise<string | null> {
  const msg = await balanceDueMessage(data.orderId, data.amountMinor, data.reason);
  return msg ? queueWhatsApp(msg) : null;
}

/** Queues the "refund issued" WhatsApp update. */
export async function queueRefundUpdate(data: JobEvents["order/refund.issued"]): Promise<string | null> {
  const msg = await refundIssuedMessage(data.orderId, data.amountMinor, data.toCredit);
  return msg ? queueWhatsApp(msg) : null;
}

/** Queues the firm shipping quote with its pay link for a lead. */
export async function queueLeadQuote(data: JobEvents["lead/quote.sent"]): Promise<string | null> {
  const msg = await leadQuoteMessage(data.leadId, data.reference);
  return msg ? queueWhatsAppToContact(msg) : null;
}
