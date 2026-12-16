import "server-only";
import { deliverWhatsApp, markNotificationFailed } from "@/lib/notifications/whatsapp";
import { inngest } from "@/lib/jobs/client";
import type { JobEvents } from "@/lib/jobs/events";
import { queueBalanceUpdate, queueRefundUpdate, queueLeadQuote, queueStatusUpdate } from "@/lib/jobs/handlers";
import { answerInbound } from "@/lib/whatsapp/inbound";
import { checkDutySourcesDaily, refreshFxHourly, sweepQuotes, syncForwarderSheetDaily } from "@/lib/jobs/sweeps";

const RETRIES = 5;

/** Queue (once, memoised by the step) then deliver with retries; the final failure marks the row failed. */
function notifier<N extends keyof JobEvents>(id: string, event: N, queue: (data: JobEvents[N]) => Promise<string | null>) {
  const client = inngest();
  return client.createFunction(
    {
      id,
      retries: RETRIES,
      triggers: [{ event }],
    },
    async ({ event: e, step }) => {
      const notificationId = await step.run("queue", () => queue(e.data as JobEvents[N]));
      if (!notificationId) return { skipped: true };
      try {
        const result = await step.run("deliver", () => deliverWhatsApp(notificationId));
        return { notificationId, result };
      } catch (err) {
        // step.run rethrows once its own retries are spent: record the failure for staff.
        await step.run("mark-failed", () => markNotificationFailed(notificationId, (err as Error).message));
        throw err;
      }
    },
  );
}

export function functions() {
  const client = inngest();
  return [
    notifier("notify-order-status", "order/status.changed", queueStatusUpdate),
    notifier("notify-balance-due", "order/balance.raised", queueBalanceUpdate),
    notifier("notify-refund-issued", "order/refund.issued", queueRefundUpdate),
    notifier("notify-lead-quote", "lead/quote.sent", queueLeadQuote),
    // Answering is claimed once per message (retries never answer twice); delivery of the reply retries.
    notifier("answer-whatsapp-message", "whatsapp/message.received", ({ inboundId }) => answerInbound(inboundId)),
    client.createFunction({ id: "sweep-quotes", retries: 2, triggers: [{ cron: "*/15 * * * *" }] }, async ({ step }) => step.run("sweep", () => sweepQuotes())),
    client.createFunction({ id: "sync-forwarder-sheet", retries: 2, triggers: [{ cron: "0 3 * * *" }] }, async ({ step }) => step.run("sync", () => syncForwarderSheetDaily())),
    client.createFunction({ id: "check-duty-sources", retries: 2, triggers: [{ cron: "0 4 * * *" }] }, async ({ step }) => step.run("check", () => checkDutySourcesDaily())),
    client.createFunction({ id: "refresh-fx", retries: 2, triggers: [{ cron: "0 * * * *" }] }, async ({ step }) => step.run("refresh", () => refreshFxHourly())),
  ];
}
