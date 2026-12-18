"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { listCart, removeCartItem, setCartQuantity } from "@/lib/cart/service";
import { logger } from "@/lib/logger";
import { createQuote, QuoteError } from "@/lib/quotes/service";
import { rateLimit } from "@/lib/rate-limit";

export interface CartState {
  error?: string;
}

const idSchema = z.string().uuid();

export async function removeFromCart(formData: FormData) {
  const user = await requireUser("/cart");
  const id = idSchema.safeParse(formData.get("id"));
  if (id.success) await removeCartItem(user.id, id.data);
  revalidatePath("/cart");
}

export async function updateCartQuantity(formData: FormData) {
  const user = await requireUser("/cart");
  const parsed = z.object({ id: idSchema, quantity: z.coerce.number().int().min(0).max(100_000) }).safeParse(Object.fromEntries(formData));
  if (parsed.success) await setCartQuantity(user.id, parsed.data.id, parsed.data.quantity);
  revalidatePath("/cart");
}

/** One quote for the whole cart (so China delivery and freight are shared across items). */
export async function quoteCart(_prev: CartState, formData: FormData): Promise<CartState> {
  const user = await requireUser("/cart");
  const method = z.enum(["air", "sea"]).safeParse(formData.get("method"));
  if (!method.success) return { error: "Choose air or sea shipping." };
  const limit = await rateLimit(`quote:${user.id}`, 30, 60 * 60);
  if (!limit.ok) return { error: "You've asked for a lot of quotes. Please wait a little and try again." };

  const items = await listCart(user.id);
  let quoteId: string;
  try {
    ({ quoteId } = await createQuote({
      userId: user.id,
      method: method.data,
      lines: items.map((i) => ({ platform: i.platform, productId: i.productId, skuId: i.skuId ?? "", quantity: i.quantity, note: i.snapshot.note })),
      request: { inputType: "url", rawInput: "cart" },
    }));
  } catch (err) {
    if (err instanceof QuoteError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "cart quote failed");
    return { error: "We couldn't price your cart right now. Please try again." };
  }
  redirect(`/quotes/${quoteId}`);
}
