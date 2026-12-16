import "server-only";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { deliverWhatsApp, markNotificationFailed } from "@/lib/notifications/whatsapp";
import { answerInbound } from "@/lib/whatsapp/inbound";
import { inngest } from "./client";
import type { JobEvents, JobName } from "./events";
import { queueBalanceUpdate, queueLeadQuote, queueRefundUpdate, queueStatusUpdate } from "./handlers";

const INLINE: { [N in JobName]: (data: JobEvents[N]) => Promise<string | null> } = {
  "order/status.changed": queueStatusUpdate,
  "order/balance.raised": queueBalanceUpdate,
  "order/refund.issued": queueRefundUpdate,
  "lead/quote.sent": queueLeadQuote,
  "whatsapp/message.received": ({ inboundId }) => answerInbound(inboundId),
};

/**
 * Publishes a background event. With JOBS_MODE=inngest it goes to Inngest (retries, crons);
 * with JOBS_MODE=inline (local dev, tests) the handler runs right away and failures are logged,
 * never thrown, so a WhatsApp problem can't undo a payment or a status change.
 */
export async function publish<N extends JobName>(name: N, data: JobEvents[N]): Promise<void> {
  if (env().JOBS_MODE === "inngest") {
    await inngest().send({ name, data });
    return;
  }
  let notificationId: string | null = null;
  try {
    notificationId = await INLINE[name](data);
    if (notificationId) await deliverWhatsApp(notificationId);
  } catch (err) {
    logger.error({ err: (err as Error).message, name }, "inline job failed");
    if (notificationId) await markNotificationFailed(notificationId, (err as Error).message);
  }
}
