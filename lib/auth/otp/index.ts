import "server-only";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import { FallbackOtpSender, MockOtpSender, StubSmsOtpSender, WhatsAppOtpSender } from "./senders";
import type { OtpSender } from "./types";

export type { OtpSender } from "./types";

/** Builds the OtpSender for the current environment. */
export function getOtpSender(): OtpSender {
  const e = env();
  if (e.WHATSAPP_MODE === "mock") {
    return new MockOtpSender(async ({ phoneE164, body }) => {
      await db.insert(schema.notifications).values({
        channel: "whatsapp",
        toPhone: phoneE164,
        template: "otp_code",
        body,
        status: "mock",
        costCategory: "authentication",
      });
    });
  }
  const whatsapp = new WhatsAppOtpSender(
    new WhatsAppCloudClient({
      apiVersion: e.WHATSAPP_API_VERSION,
      phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: e.WHATSAPP_ACCESS_TOKEN,
    }),
  );
  const sms = new StubSmsOtpSender();
  return e.OTP_CHANNEL === "sms" ? new FallbackOtpSender([sms, whatsapp]) : new FallbackOtpSender([whatsapp, sms]);
}
