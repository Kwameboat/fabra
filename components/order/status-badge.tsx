import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/state-machine";
import { cn } from "@/lib/utils";

const TONE: Partial<Record<OrderStatus, string>> = {
  AWAITING_PAYMENT: "bg-amber-100 text-amber-900",
  DELIVERED: "bg-green-100 text-green-900",
  CANCELLED: "bg-zinc-200 text-zinc-700",
  REFUNDED: "bg-zinc-200 text-zinc-700",
  PROBLEM: "bg-red-100 text-red-900",
  ON_HOLD: "bg-red-100 text-red-900",
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span data-testid="order-status" className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[status] ?? "bg-secondary text-ink")}>
      {STATUS_LABELS[status]}
    </span>
  );
}
