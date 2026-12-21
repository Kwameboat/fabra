"use client";

import { Minus, Plus } from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/catalog/types";
import { findVariant, unitPriceFen, variantOptions } from "@/lib/catalog/variants";
import { convertMinor } from "@/lib/fx/decimal";
import { formatMoney } from "@/lib/money";
import { itemFreight, type ItemShippingParams } from "@/lib/shipping/item-estimate";
import { cn } from "@/lib/utils";
import { addToCartAction, getQuote, type QuoteFormState } from "./actions";

type Props = Pick<Product, "platform" | "productId" | "variants" | "moq" | "priceTiers"> & {
  /** CNY → GHS rate, for the running item total as the quantity changes. */
  cnyToGhs: string;
  /** FaBraH's own minimum order value (GHS minor), checked again by the quote. */
  minOrderMinor: number;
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
  const belowMoq = qty < product.moq;
  // Price per piece at this quantity (1688 price breaks), from the chosen option or the cheapest.
  const unitFen = unitPriceFen(
    product,
    variant ?? product.variants.reduce((a, v) => (v.priceFen < a.priceFen ? v : a)),
    Math.max(qty, 1),
  );
  const ghs = (fen: number) => formatMoney(convertMinor(fen, product.cnyToGhs));
  const itemsMinor = convertMinor(unitFen * Math.max(qty, 1), product.cnyToGhs);
  // Pieces needed to reach FaBraH's minimum order value at this price (rounded up).
  const piecesForMinimum =
    product.minOrderMinor > itemsMinor
      ? Math.ceil(product.minOrderMinor / Math.max(1, convertMinor(unitFen, product.cnyToGhs)))
      : 0;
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
          <p className="text-xs text-muted-foreground">
            This listing&apos;s options aren&apos;t shown here. Our buyer picks exactly what you write.
          </p>
        </div>
      ) : null}

      <div className="space-y-2">
        <label htmlFor="quantity" className="text-sm font-semibold">
          Quantity{product.moq > 1 ? ` (minimum ${product.moq})` : ""}
        </label>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Fewer"
            onClick={() => setQty((q) => Math.max(product.moq, q - 1))}
          >
            <Minus />
          </Button>
          <input
            id="quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            min={product.moq}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
            className="h-11 w-24 rounded-xl border border-input bg-white text-center text-lg"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="More"
            onClick={() => setQty((q) => Math.max(product.moq, q + 1))}
          >
            <Plus />
          </Button>
        </div>
        {belowMoq ? (
          <p role="status" className="rounded-xl bg-gold-soft px-3 py-2 text-sm font-medium text-ink">
            The seller&apos;s minimum order is {product.moq} pieces. Add {product.moq - qty} more to order.{" "}
            <button type="button" className="font-bold underline" onClick={() => setQty(product.moq)}>
              Set to {product.moq}
            </button>
          </p>
        ) : piecesForMinimum > qty ? (
          <p role="status" className="rounded-xl bg-gold-soft px-3 py-2 text-sm font-medium text-ink">
            Our minimum order is {formatMoney(product.minOrderMinor)} of goods (this is ≈ {formatMoney(itemsMinor)}).
            Order about {piecesForMinimum} pieces, or add other items to your cart.{" "}
            <button type="button" className="font-bold underline" onClick={() => setQty(piecesForMinimum)}>
              Set to {piecesForMinimum}
            </button>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            ≈ <span className="font-semibold text-ink">{ghs(unitFen)}</span> each at this quantity · items ≈{" "}
            <span className="font-semibold text-ink">{ghs(unitFen * qty)}</span> before shipping and fees
          </p>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Shipping to Ghana</legend>
        <label className="flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3.5 has-[:checked]:border-ink has-[:checked]:bg-gold-soft">
          <input type="radio" name="method" value="air" defaultChecked className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Air</span>{" "}
            <span className="text-sm text-muted-foreground">· about 1–2 weeks</span>
            <FreightLine f={freightFor("air")} qty={qty} />
          </span>
        </label>
        <label className="flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3.5 has-[:checked]:border-ink has-[:checked]:bg-gold-soft">
          <input type="radio" name="method" value="sea" className="size-5 accent-ink" />
          <span>
            <span className="font-medium">Sea</span>{" "}
            <span className="text-sm text-muted-foreground">· about 6–9 weeks, cheaper for heavy items</span>
            <FreightLine f={freightFor("sea")} qty={qty} />
          </span>
        </label>
        {ship && freight.length ? (
          <p className="text-xs text-muted-foreground">
            Estimated shipping to Ghana for {qty} pc{qty === 1 ? "" : "s"} (about{" "}
            {Math.round(ship.kgPerUnit * qty * 100) / 100} kg
            {ship.weightEstimated ? ", typical weight for this kind of item" : ""}). The final amount is set when we
            weigh your parcel in China.
          </p>
        ) : null}
      </fieldset>

      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {outOfStock ? <p className="text-sm font-medium text-destructive">That option is out of stock.</p> : null}

      <Button type="submit" size="lg" className="w-full" disabled={pending || !variant || outOfStock || belowMoq}>
        {quotePending
          ? "Working out your price…"
          : !variant
            ? "Choose an option"
            : belowMoq
              ? `Minimum order is ${product.moq}`
              : "Get my price in GHS"}
      </Button>
      <Button
        type="submit"
        formAction={cartAction}
        variant="outline"
        size="lg"
        className="w-full"
        disabled={pending || !variant || outOfStock || belowMoq}
      >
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
