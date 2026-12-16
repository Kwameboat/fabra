import { ORDER_STATUSES } from "@/lib/db/schema";

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Main path of an order (§6). */
export const MAIN_PATH: OrderStatus[] = [
  "QUOTED",
  "AWAITING_PAYMENT",
  "PAID",
  "PURCHASING",
  "PURCHASED",
  "AT_CHINA_WAREHOUSE",
  "QC_DONE",
  "IN_BATCH",
  "SHIPPED",
  "ARRIVED_GHANA",
  "CUSTOMS_CLEARED",
];

/** Statuses from which ON_HOLD / PROBLEM can be entered (and later returned to). */
const ACTIVE: OrderStatus[] = [
  "PAID",
  "PURCHASING",
  "PURCHASED",
  "AT_CHINA_WAREHOUSE",
  "QC_DONE",
  "IN_BATCH",
  "SHIPPED",
  "ARRIVED_GHANA",
  "CUSTOMS_CLEARED",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
];

/** Money has been taken but goods have not left China: a refund is still possible. */
const REFUNDABLE: OrderStatus[] = ["PAID", "PURCHASING", "PURCHASED", "AT_CHINA_WAREHOUSE", "QC_DONE", "ON_HOLD", "PROBLEM"];

const T: Partial<Record<OrderStatus, OrderStatus[]>> = {
  QUOTED: ["AWAITING_PAYMENT", "CANCELLED"],
  AWAITING_PAYMENT: ["PAID", "CANCELLED"],
  PAID: ["PURCHASING"],
  PURCHASING: ["PURCHASED"],
  PURCHASED: ["AT_CHINA_WAREHOUSE"],
  AT_CHINA_WAREHOUSE: ["QC_DONE"],
  QC_DONE: ["IN_BATCH"],
  IN_BATCH: ["SHIPPED", "QC_DONE"], // QC_DONE = removed from a batch before it ships
  SHIPPED: ["ARRIVED_GHANA"],
  ARRIVED_GHANA: ["CUSTOMS_CLEARED"],
  CUSTOMS_CLEARED: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
  READY_FOR_PICKUP: ["DELIVERED", "OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED", "READY_FOR_PICKUP"], // failed delivery -> collect at pickup point
  REFUND_PENDING: ["REFUNDED", "PARTIALLY_REFUNDED"],
  // Partial refund (e.g. one line out of stock): the rest of the order continues from
  // previousStatus (added below), or is refunded in full later.
  PARTIALLY_REFUNDED: ["REFUND_PENDING", "ON_HOLD", "PROBLEM"],
};

export type TransitionBlock =
  | "NOT_ALLOWED"
  | "BALANCE_DUE"
  | "NO_PREVIOUS_STATUS"
  | "TERMINAL";

export interface TransitionContext {
  /** Outstanding balance in minor units; > 0 blocks hand-over to the customer. */
  balanceDueMinor?: number;
  /** Status to return to when leaving ON_HOLD / PROBLEM. */
  previousStatus?: OrderStatus | null;
}

export const TERMINAL: OrderStatus[] = ["DELIVERED", "CANCELLED", "REFUNDED"];

/** Every status `from` may move to, before context checks. */
export function nextStatuses(from: OrderStatus, ctx: TransitionContext = {}): OrderStatus[] {
  if (TERMINAL.includes(from)) return [];
  const out = new Set<OrderStatus>(T[from] ?? []);
  if (ACTIVE.includes(from)) {
    out.add("ON_HOLD");
    out.add("PROBLEM");
  }
  if (REFUNDABLE.includes(from)) out.add("REFUND_PENDING");
  if (from === "ON_HOLD" || from === "PROBLEM") {
    if (ctx.previousStatus) out.add(ctx.previousStatus);
    out.add(from === "ON_HOLD" ? "PROBLEM" : "ON_HOLD");
  }
  if (from === "PARTIALLY_REFUNDED" && ctx.previousStatus) out.add(ctx.previousStatus);
  // Cancelling after payment always goes through a refund (REFUND_PENDING), never straight to CANCELLED.
  return [...out];
}

export function checkTransition(from: OrderStatus, to: OrderStatus, ctx: TransitionContext = {}): TransitionBlock | null {
  if (TERMINAL.includes(from)) return "TERMINAL";
  const resumable = from === "ON_HOLD" || from === "PROBLEM" || from === "PARTIALLY_REFUNDED";
  if (resumable && !ctx.previousStatus && MAIN_PATH.concat(["READY_FOR_PICKUP", "OUT_FOR_DELIVERY"]).includes(to)) {
    return "NO_PREVIOUS_STATUS";
  }
  if (!nextStatuses(from, ctx).includes(to)) return "NOT_ALLOWED";
  // Goods are only handed over once any balance (extra freight/duty after weighing) is paid.
  if ((to === "DELIVERED" || to === "OUT_FOR_DELIVERY") && (ctx.balanceDueMinor ?? 0) > 0) return "BALANCE_DUE";
  return null;
}

export class TransitionError extends Error {
  constructor(
    readonly from: OrderStatus,
    readonly to: OrderStatus,
    readonly reason: TransitionBlock,
  ) {
    super(
      reason === "BALANCE_DUE"
        ? `Order can't move to ${to} while a balance is due`
        : `Order can't move from ${from} to ${to} (${reason})`,
    );
    this.name = "TransitionError";
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus, ctx: TransitionContext = {}): void {
  const block = checkTransition(from, to, ctx);
  if (block) throw new TransitionError(from, to, block);
}

const PAUSE: OrderStatus[] = ["ON_HOLD", "PROBLEM", "REFUND_PENDING", "PARTIALLY_REFUNDED"];

/**
 * previous_status to store after a transition: the last "progress" status, remembered while the
 * order is paused (ON_HOLD, PROBLEM, REFUND_PENDING, PARTIALLY_REFUNDED) so it can resume there.
 */
export function previousStatusAfter(from: OrderStatus, to: OrderStatus, current: OrderStatus | null): OrderStatus | null {
  if (!PAUSE.includes(to)) return null;
  return PAUSE.includes(from) ? current : from;
}

/** Customer-facing wording for each status. */
export const STATUS_LABELS: Record<OrderStatus, string> = {
  QUOTED: "Quoted",
  AWAITING_PAYMENT: "Waiting for payment",
  PAID: "Paid",
  PURCHASING: "Buying from the seller",
  PURCHASED: "Bought",
  AT_CHINA_WAREHOUSE: "At our China warehouse",
  QC_DONE: "Quality checked",
  IN_BATCH: "Packed for shipping",
  SHIPPED: "On the way to Ghana",
  ARRIVED_GHANA: "Arrived in Ghana",
  CUSTOMS_CLEARED: "Cleared customs",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  ON_HOLD: "On hold",
  CANCELLED: "Cancelled",
  REFUND_PENDING: "Refund in progress",
  REFUNDED: "Refunded",
  PARTIALLY_REFUNDED: "Partly refunded",
  PROBLEM: "Needs attention",
};
