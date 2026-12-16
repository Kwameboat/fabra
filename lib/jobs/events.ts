import type { OrderStatus } from "@/lib/orders/state-machine";

/** Background events. Payloads hold ids only; handlers re-read the database. */
export interface JobEvents {
  "order/status.changed": { orderId: string; to: OrderStatus };
  "order/balance.raised": { orderId: string; amountMinor: number; reason: string };
}

export type JobName = keyof JobEvents;
