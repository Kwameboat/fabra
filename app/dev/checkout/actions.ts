"use server";

import { eq, sql } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { devToolsEnabled, env } from "@/lib/env";
import { MOCK_WEBHOOK_SECRET } from "@/lib/payments";
import { signPaystack } from "@/lib/payments/signature";
import { handlePaystackWebhook } from "@/lib/payments/webhook";

const input = z.object({ reference: z.string().min(5).max(64), outcome: z.enum(["success", "failed"]) });

/**
 * Records the tester's choice, then delivers a signed Paystack-shaped webhook through the real
 * handler (signature check, idempotency, re-verify), and returns to the callback page.
 */
export async function mockPay(formData: FormData) {
  if (!devToolsEnabled() || env().PAYSTACK_MODE !== "mock") notFound();
  const { reference, outcome } = input.parse(Object.fromEntries(formData));
  const [payment] = await db
    .update(schema.payments)
    .set({ raw: sql`coalesce(${schema.payments.raw}, '{}'::jsonb) || ${JSON.stringify({ mockOutcome: outcome })}::jsonb` })
    .where(eq(schema.payments.reference, reference))
    .returning();
  if (!payment) notFound();

  const body = JSON.stringify({
    event: outcome === "success" ? "charge.success" : "charge.failed",
    data: { id: `mock_${reference}`, reference, status: outcome, amount: payment.amountMinor, currency: payment.currency },
  });
  await handlePaystackWebhook(body, signPaystack(body, MOCK_WEBHOOK_SECRET));
  redirect(`/checkout/callback?${new URLSearchParams({ reference })}`);
}
