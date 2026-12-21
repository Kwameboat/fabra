"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext, sendCodeSchema, verifyCodeSchema } from "@/lib/auth/login-schema";
import { NOT_ON_WHATSAPP, TOO_BUSY } from "@/lib/auth/otp/senders";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface FormState {
  error?: string;
}

export async function sendCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = sendCodeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details" };
  const { phone, next } = parsed.data;

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const [byPhone, byIp] = await Promise.all([
    rateLimit(`otp:phone:${phone}`, 5, 60 * 60),
    rateLimit(`otp:ip:${ip}`, 20, 60 * 60),
  ]);
  if (!byPhone.ok || !byIp.ok) return { error: "Too many codes requested. Please wait a while and try again." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({ phone });
  if (error) {
    logger.warn({ err: error.message }, "signInWithOtp failed");
    // Supabase passes our hook's message through, so "not on WhatsApp" reaches the person.
    if (error.message.includes(NOT_ON_WHATSAPP)) return { error: NOT_ON_WHATSAPP };
    if (error.message.includes(TOO_BUSY)) return { error: TOO_BUSY };
    return { error: "We couldn't send your code on WhatsApp. Please try again." };
  }
  redirect(`/login/verify?phone=${encodeURIComponent(phone)}&next=${encodeURIComponent(safeNext(next))}`);
}

export async function verifyCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = verifyCodeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the code" };
  const { phone, code, next } = parsed.data;

  const limit = await rateLimit(`otp-verify:${phone}`, 10, 15 * 60);
  if (!limit.ok) return { error: "Too many attempts. Request a new code in a few minutes." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ phone, token: code, type: "sms" });
  if (error || !data.user) return { error: "That code is wrong or has expired." };

  // Consent was given on the previous screen (required to request a code). Record it once.
  await db
    .update(schema.users)
    .set({ consentAt: new Date() })
    .where(and(eq(schema.users.id, data.user.id), isNull(schema.users.consentAt)));

  redirect(safeNext(next));
}
