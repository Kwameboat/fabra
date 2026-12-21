"use client";

import { Minus, Plus } from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/catalog/types";
import { findVariant, variantOptions } from "@/lib/catalog/variants";
import { formatMoney } from "@/lib/money";
import { itemFreight, type ItemShippingParams } from "@/lib/shipping/item-estimate";
import { cn } from "@/lib/utils";
import { addToCartAction, getQuote, type QuoteFormState } from "./actions";

type Props = Pick<Product, "platform" | "productId" | "variants" | "moq"> & {
  /** Rates and weight per piece for the live shipping estimate; left out when rates aren't set up. */
  shipping?: { params: ItemShippingParams; kgPerUnit: number; weightEstimated: boolean };
};

export function BuyForm(product: Props) {
  const options = useMemo(() => variantOptions(product), [product]);
  const [selection, setSelection] = useState<Record<string, string>>(() =>
    product.variants.length === 1 ? { ...product.variants[0]!.attributes } : {},
  );
  const [qty, setQty] = useState(product.moq);
  const [quoteState, action, quotePending] = useActionState<QuoteFormState, FormData>(getQuote, {});
  const [cartState, cartAction, cartPending] = useActionState<QuoteFormState, FormData>(addToCartAction, {});
  const pending = quotePending || cartPending;
  const error = cartState.error ?? quoteState.error;
  const variant = findVariant(product, selection);
  const outOfStock = variant?.stock === 0;
  const ship = product.shipping;
  const freight = useMemo(() => (ship && qty >= 1 ? itemFreight(ship.params, ship.kgPerUnit, qty) : []), [ship, qty]);
  const freightFor = (m: "air" | "sea") => freight.find((f) => f.method === m);

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="platform" value={product.platform} />
      <input type="hidden" name="productId" value={product.productId} />
      <input type="hidden" name="skuId" value={variant?.skuId ?? ""} />

      {options.map((opt) => (
        <fieldset key={opt.name} className="space-y-2">
          <legend className="text-sm font-semibold">{opt.name}</legend>
          <div className="flex flex-wrap gap-2">
            {opt.values.map((val) => {
              const selected = selection[opt.name] === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelection((s) => ({ ...s, [opt.name]: val }))}
                  className={cn(
                    "min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
                    selected ? "border-ink bg-ink text-white shadow-sm" : "border-input bg-white hover:border-ink/40",
                  )}
                >
                  {val}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      {options.length === 0 ? (
        <div className="space-y-2">
          <label htmlFor="note" className="text-sm font-semibold">
            Colour, size or style you want <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input
            id="note"
            name="note"
            maxLength={120}
            placeholder="e.g. Black, size 42"
            className="h-11 w-full rounded-xl border border-input bg-white px-3 text-base"
          />
          <p className="text-xs text-muted-foreground">This listing&apos;s options aren&apos;t shown here. Our buyer picks exactly what you write.</p>
        </div>
      ) : null}

      <div className="space-y-2">
        <label htmlFor="quantity" className="text-sm font-semibold">
          Quantity{product.moq > 1 ? ` (minimum ${product.moq})` : ""}
        </label>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Fewer" onClick={() => setQty((q) => Math.max(product.moq, q - 1))}>
            <Minus />
          </Button>
          <input
            id="quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            min={product.moq}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || product.moq))}
            className="h-11 w-24 rounded-xl border border-input bg-white text-center text-lg"
          />
          <Button type="button" variant="outline" size="icon" aria-label="More" onClick={() => setQty((q) => q + 1)}>
            <Plus />
          </Button>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Shipping to Ghana</legend>
        <label className="flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3.5 has-[:checked]:border-ink has-[:checked]:bg-gold-soft">
          <input type="radio" name="method" value="air" defaultChecked className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Air</span> <span className="text-sm text-muted-foreground">· about 1–2 weeks</span>
            <FreightLine f={freightFor("air")} qty={qty} />
          </span>
        </label>
        <label className="flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3.5 has-[:checked]:border-ink has-[:checked]:bg-gold-soft">
          <input type="radio" name="method" value="sea" className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Sea</span> <span className="text-sm text-muted-foreground">· about 6–9 weeks, cheaper for heavy items</span>
            <FreightLine f={freightFor("sea")} qty={qty} />
          </span>
        </label>
        {ship && freight.length ? (
          <p className="text-xs text-muted-foreground">
            Estimated shipping to Ghana for {qty} pc{qty === 1 ? "" : "s"} (about {Math.round(ship.kgPerUnit * qty * 100) / 100} kg
            {ship.weightEstimated ? ", typical weight for this kind of item" : ""}). The final amount is set when we weigh your parcel in China.
          </p>
        ) : null}
      </fieldset>

      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {outOfStock ? <p className="text-sm font-medium text-destructive">That option is out of stock.</p> : null}

      <Button type="submit" size="lg" className="w-full" disabled={pending || !variant || outOfStock}>
        {quotePending ? "Working out your price…" : variant ? "Get my price in GHS" : "Choose an option"}
      </Button>
      <Button type="submit" formAction={cartAction} variant="outline" size="lg" className="w-full" disabled={pending || !variant || outOfStock}>
        {cartPending ? "Adding…" : "Add to cart"}
      </Button>
    </form>
  );
}

function FreightLine({ f, qty }: { f: { totalMinor: number } | undefined; qty: number }) {
  if (!f) return null;
  return (
    <span className="block text-sm font-semibold text-ink">
      ≈ {formatMoney(f.totalMinor)} shipping{qty > 1 ? ` for ${qty} pcs` : ""}
    </span>
  );
}
