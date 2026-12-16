"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { quoteCart, type CartState } from "./actions";

export function QuoteCartForm() {
  const [state, action, pending] = useActionState<CartState, FormData>(quoteCart, {});
  return (
    <form action={action} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Shipping to Ghana</legend>
        <label className="flex min-h-11 items-center gap-3 rounded-md border bg-white px-3">
          <input type="radio" name="method" value="air" defaultChecked className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Air</span> <span className="text-sm text-muted-foreground">· about 1–2 weeks</span>
          </span>
        </label>
        <label className="flex min-h-11 items-center gap-3 rounded-md border bg-white px-3">
          <input type="radio" name="method" value="sea" className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Sea</span> <span className="text-sm text-muted-foreground">· about 6–9 weeks</span>
          </span>
        </label>
      </fieldset>
      {state.error ? <p className="text-sm font-medium text-destructive">{state.error}</p> : null}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Working out your price…" : "Get my price in GHS"}
      </Button>
    </form>
  );
}
