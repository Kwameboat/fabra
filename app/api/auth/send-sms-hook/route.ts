import { z } from "zod";
import { getOtpSender } from "@/lib/auth/otp";
import { keepStaffLoginCode } from "@/lib/auth/totp";
import { verifyStandardWebhook } from "@/lib/auth/standard-webhooks";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { toE164 } from "@/lib/phone";

const payloadSchema = z.object({
  user: z.object({ id: z.string(), phone: z.string().min(5) }),
  sms: z.object({ otp: z.string().regex(/^\d{4,10}$/) }),
});

function hookError(status: number, message: string) {
  return Response.json({ error: { http_code: status, message } }, { status });
}

/**
 * Supabase Auth "Send SMS" hook. Supabase generates the OTP and calls this endpoint;
 * we deliver it with our OtpSender (WhatsApp template by default).
 */
export async function POST(request: Request) {
  if (!env().SEND_SMS_HOOK_SECRET) {
    logger.error("SEND_SMS_HOOK_SECRET is not set; refusing OTP hook calls");
    return hookError(500, "OTP delivery is not configured");
  }
  const body = await request.text();
  const ok = verifyStandardWebhook({
    secret: env().SEND_SMS_HOOK_SECRET,
    body,
    headers: {
      id: request.headers.get("webhook-id"),
      timestamp: request.headers.get("webhook-timestamp"),
      signature: request.headers.get("webhook-signature"),
    },
  });
  if (!ok) return hookError(401, "Invalid signature");

  const parsed = payloadSchema.safeParse(JSON.parse(body || "{}"));
  if (!parsed.success) return hookError(400, "Invalid payload");

  const phone = toE164(`+${parsed.data.user.phone.replace(/^\+/, "")}`);
  if (!phone) return hookError(400, "Invalid phone number");

  // Staff with an authenticator app can sign in with it, even when WhatsApp isn't working.
  const kept = await keepStaffLoginCode(phone, parsed.data.sms.otp).catch((err: Error) => {
    logger.error({ err: err.message }, "Could not keep staff login code");
    return false;
  });

  try {
    await getOtpSender().send(phone, parsed.data.sms.otp);
    return Response.json({});
  } catch (err) {
    if (kept) {
      logger.warn({ err: (err as Error).message, userId: parsed.data.user.id }, "OTP delivery failed; staff can use their authenticator");
      return Response.json({});
    }
    logger.error({ err: (err as Error).message, userId: parsed.data.user.id }, "OTP delivery failed");
    return hookError(502, "We could not send your code. Please try again.");
  }
}
