import { Check, Circle } from "lucide-react";
import { MAIN_PATH, STATUS_LABELS, type OrderStatus } from "@/lib/orders/state-machine";
import { cn } from "@/lib/utils";

interface Event {
  id: string;
  toStatus: OrderStatus;
  createdAt: Date;
}

const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Customer timeline: the main journey with the date each step was reached, plus any
 * off-path events (on hold, refunds) in the order they happened.
 */
export function OrderTimeline({ status, deliveryMethod, events }: { status: OrderStatus; deliveryMethod: "pickup" | "delivery"; events: Event[] }) {
  const reached = new Map<OrderStatus, Date>();
  for (const e of events) if (!reached.has(e.toStatus)) reached.set(e.toStatus, e.createdAt);
  const path: OrderStatus[] = [...MAIN_PATH.filter((s) => s !== "QUOTED"), deliveryMethod === "delivery" ? "OUT_FOR_DELIVERY" : "READY_FOR_PICKUP", "DELIVERED"];
  const offPath = events.filter((e) => !path.includes(e.toStatus) && e.toStatus !== "QUOTED");

  return (
    <div className="space-y-4">
      <ol className="space-y-3">
        {path.map((s) => {
          const at = reached.get(s);
          const current = s === status;
          return (
            <li key={s} className="flex items-start gap-3">
              {at ? <Check className="mt-0.5 size-5 shrink-0 rounded-full bg-primary p-0.5 text-ink" aria-hidden /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />}
              <div className={cn("text-sm", !at && "text-muted-foreground", current && "font-semibold")}>
                <p>{STATUS_LABELS[s]}</p>
                {at ? <p className="text-xs text-muted-foreground">{fmt(at)}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {offPath.length ? (
        <ul className="space-y-1 border-t pt-3 text-sm">
          {offPath.map((e) => (
            <li key={e.id}>
              <span className="font-medium">{STATUS_LABELS[e.toStatus]}</span> <span className="text-xs text-muted-foreground">· {fmt(e.createdAt)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
