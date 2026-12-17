"use client";

import { useActionState, useState } from "react";
import { AddressFields } from "@/components/address/address-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { checkoutTotals } from "@/lib/pricing/delivery";
import type { PricingConfig } from "@/lib/pricing/types";
import { cn } from "@/lib/utils";
import { payForQuote, type CheckoutState } from "./actions";

interface Props {
  quoteId: string;
  quoteTotalMinor: number;
  feeConfig: Pick<PricingConfig, "delivery_fee_minor_by_region" | "payment_fee_bps" | "payment_fee_mode" | "round_total_to_minor">;
  pickups: { id: string; name: string; detail: string }[];
  addresses: { id: string; region: string; text: string; isDefault: boolean }[];
  defaultPhone: string;
  /** Customer's store credit balance (pesewas). */
  creditMinor: number;
}

const option = "flex min-h-11 items-start gap-3 rounded-md border bg-white p-3";

export function CheckoutForm({ quoteId, quoteTotalMinor, feeConfig, pickups, addresses, defaultPhone, creditMinor }: Props) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(payForQuote, {});
  const [method, setMethod] = useState<"pickup" | "delivery">("pickup");
  const [addressId, setAddressId] = useState(addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "new");
  const [newRegion, setNewRegion] = useState("");
  const [useCredit, setUseCredit] = useState(creditMinor > 0);

  const region = addressId === "new" ? newRegion : (addresses.find((a) => a.id === addressId)?.region ?? "");
  const totals =
    method === "delivery" && region ? checkoutTotals(quoteTotalMinor, { method: "delivery", region }, feeConfig) : checkoutTotals(quoteTotalMinor, { method: "pickup" }, feeConfig);

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="quoteId" value={quoteId} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">How do you want to get it?</legend>
        <label className={option}>
          <input type="radio" name="method" value="pickup" checked={method === "pickup"} onChange={() => setMethod("pickup")} className="mt-1 size-5 accent-ink" />
          <span>
            <span className="font-medium">Pick up</span> <span className="text-sm text-muted-foreground">· free</span>
          </span>
        </label>
        <label className={option}>
          <input type="radio" name="method" value="delivery" checked={method === "delivery"} onChange={() => setMethod("delivery")} className="mt-1 size-5 accent-ink" />
          <span>
            <span className="font-medium">Deliver to me</span> <span className="text-sm text-muted-foreground">· fee depends on your region</span>
          </span>
        </label>
      </fieldset>

      {method === "pickup" ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Pickup point</legend>
          {pickups.map((p, i) => (
            <label key={p.id} className={option}>
              <input type="radio" name="pickupLocationId" value={p.id} defaultChecked={i === 0} className="mt-1 size-5 accent-ink" />
              <span>
                <span className="block font-medium">{p.name}</span>
                <span className="text-sm text-muted-foreground">{p.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Delivery address</legend>
          {addresses.map((a) => (
            <label key={a.id} className={option}>
              <input type="radio" name="addressId" value={a.id} checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="mt-1 size-5 accent-ink" />
              <span>{a.text}</span>
            </label>
          ))}
          <label className={cn(option, addresses.length === 0 && "sr-only")}>
            <input type="radio" name="addressId" value="new" checked={addressId === "new"} onChange={() => setAddressId("new")} className="mt-1 size-5 accent-ink" />
            <span className="font-medium">A new address</span>
          </label>
          {addressId === "new" ? <AddressFields defaultPhone={defaultPhone} onRegionChange={setNewRegion} /> : null}
        </fieldset>
      )}

      {creditMinor > 0 ? (
        <label className={option}>
          <input type="checkbox" name="useCredit" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} className="mt-1 size-5 accent-ink" />
          <span>
            <span className="font-medium">Use my FaBraH credit</span> <span className="text-sm text-muted-foreground">· {formatMoney(creditMinor)} available</span>
          </span>
        </label>
      ) : null}

      <Card>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Your quote</dt>
            <dd className="tabular-nums">{formatMoney(totals.quoteTotalMinor)}</dd>
          </div>
          {method === "delivery" ? (
            <div className="flex justify-between">
              <dt>Delivery in Ghana</dt>
              <dd className="tabular-nums">{region ? formatMoney(totals.totalMinor - totals.quoteTotalMinor) : "choose a region"}</dd>
            </div>
          ) : null}
          {useCredit && creditMinor > 0 ? (
            <div className="flex justify-between">
              <dt>Store credit</dt>
              <dd className="tabular-nums">−{formatMoney(Math.min(creditMinor, totals.totalMinor))}</dd>
            </div>
          ) : null}
          <div className="flex justify-between pt-2 text-lg font-bold">
            <dt>Total to pay</dt>
            <dd className="tabular-nums" data-testid="checkout-total">
              {formatMoney(useCredit ? Math.max(0, totals.totalMinor - creditMinor) : totals.totalMinor)}
            </dd>
          </div>
        </dl>
      </Card>

      {state.error ? <p className="text-sm font-medium text-destructive">{state.error}</p> : null}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Opening payment…" : useCredit && creditMinor >= totals.totalMinor ? "Pay with my credit" : "Pay with MoMo or card"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">Payments are processed securely by Paystack. We never see your PIN or card number.</p>
    </form>
  );
}
