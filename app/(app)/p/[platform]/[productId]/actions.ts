"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { addToCart, CartError } from "@/lib/cart/service";
import { platformSchema } from "@/lib/catalog/types";
import { logger } from "@/lib/logger";
import { createQuote, QuoteError } from "@/lib/quotes/service";
import { rateLimit } from "@/lib/rate-limit";
import { headers } from "next/headers";

const schema = z.object({
  platform: platformSchema,
  productId: z.string().regex(/^\d{1,20}$/),
  skuId: z.string().min(1).max(100),
  quantity: z.coerce.number().int().min(1).max(100_000),
  method: z.enum(["air", "sea"]),
  /** Free-text colour/size choice for listings without an options list. */
  note: z.string().trim().max(120).optional().transform((v) => v || undefined),
});

export interface QuoteFormState {
  error?: string;
}

export async function getQuote(_prev: QuoteFormState, formData: FormData): Promise<QuoteFormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Please choose an option and a quantity." };

  const user = await getCurrentUser();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const limit = await rateLimit(`quote:${user?.id ?? ip}`, 30, 60 * 60);
  if (!limit.ok) return { error: "You've asked for a lot of quotes. Please wait a little and try again." };

  let quoteId: string;
  try {
    ({ quoteId } = await createQuote({
      userId: user?.id ?? null,
      method: parsed.data.method,
      lines: [{ platform: parsed.data.platform, productId: parsed.data.productId, skuId: parsed.data.skuId, quantity: parsed.data.quantity, note: parsed.data.note }],
      request: { inputType: "url", rawInput: `${parsed.data.platform}:${parsed.data.productId}` },
    }));
  } catch (err) {
    if (err instanceof QuoteError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "createQuote failed");
    return { error: "We couldn't make your quote right now. Please try again." };
  }
  redirect(`/quotes/${quoteId}`);
}

export async function addToCartAction(_prev: QuoteFormState, formData: FormData): Promise<QuoteFormState> {
  const parsed = schema.omit({ method: true }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Please choose an option and a quantity." };
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/p/${parsed.data.platform}/${parsed.data.productId}`)}`);
  try {
    await addToCart(user.id, parsed.data);
  } catch (err) {
    if (err instanceof CartError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "addToCart failed");
    return { error: "We couldn't add that to your cart. Please try again." };
  }
  revalidatePath("/cart");
  redirect("/cart");
}
