import { Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { listCart } from "@/lib/cart/service";
import { removeFromCart, updateCartQuantity } from "./actions";
import { QuoteCartForm } from "./quote-cart-form";
import { productImageSrc } from "@/lib/catalog/image-url";

export const metadata = { title: "Cart", robots: { index: false } };

export default async function CartPage() {
  const user = await requireUser("/cart");
  const items = await listCart(user.id);

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Your cart</h1>
      {items.length === 0 ? (
        <Card className="space-y-2">
          <p>Your cart is empty.</p>
          <Link href="/" className="font-medium underline">
            Paste a product link to start
          </Link>
        </Card>
      ) : (
        <>
          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.id}>
                <Card className="flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {it.snapshot.image ? <img src={productImageSrc(it.snapshot.image)} alt="" className="size-16 shrink-0 rounded-xl bg-secondary object-cover" /> : null}
                  <div className="min-w-0 flex-1 space-y-2 text-sm">
                    <Link href={`/p/${it.platform}/${it.productId}`} className="line-clamp-2 font-medium">
                      {it.snapshot.titleEn}
                    </Link>
                    <p className="text-muted-foreground">
                      {it.snapshot.platformLabel} · {it.snapshot.variantLabel}
                    </p>
                    <div className="flex items-center gap-2">
                      <form action={updateCartQuantity} className="flex items-center gap-2">
                        <input type="hidden" name="id" value={it.id} />
                        <label className="sr-only" htmlFor={`qty-${it.id}`}>
                          Quantity
                        </label>
                        <input id={`qty-${it.id}`} name="quantity" type="number" inputMode="numeric" min={it.snapshot.moq} defaultValue={it.quantity} className="h-10 w-20 rounded-xl border border-input bg-white text-center" />
                        <Button type="submit" variant="outline" size="sm">
                          Update
                        </Button>
                      </form>
                      <form action={removeFromCart}>
                        <input type="hidden" name="id" value={it.id} />
                        <Button type="submit" variant="ghost" size="icon" aria-label={`Remove ${it.snapshot.titleEn}`}>
                          <Trash2 />
                        </Button>
                      </form>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <QuoteCartForm />
        </>
      )}
    </section>
  );
}
