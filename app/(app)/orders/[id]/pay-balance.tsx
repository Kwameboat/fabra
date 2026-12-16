"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { payBalance, type BalanceState } from "./actions";

export function PayBalanceButton({ orderId, label }: { orderId: string; label: string }) {
  const [state, action, pending] = useActionState<BalanceState, FormData>(payBalance, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Opening payment…" : label}
      </Button>
      {state.error ? <p className="text-sm font-medium text-destructive">{state.error}</p> : null}
    </form>
  );
}
