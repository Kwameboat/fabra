import "server-only";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import { EvolutionClient } from "@/lib/whatsapp/evolution";
import { checkEvolutionLimits } from "@/lib/whatsapp/evolution-guard";
import { EvolutionOtpSender, FallbackOtpSender, MockOtpSender, StubSmsOtpSender, WhatsAppOtpSender } from "./senders";
import type { OtpSender } from "./types";

export type { OtpSender } from "./types";
export { NOT_ON_WHATSAPP, NotOnWhatsAppError } from "./senders";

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
  const whatsapp =
    e.WHATSAPP_PROVIDER === "evolution"
      ? new EvolutionOtpSender(
          new EvolutionClient({
            baseUrl: e.EVOLUTION_API_URL,
            apiKey: e.EVOLUTION_API_KEY,
            instance: e.EVOLUTION_INSTANCE,
          }),
          (phone) => checkEvolutionLimits(phone),
        )
      : new WhatsAppOtpSender(
          new WhatsAppCloudClient({
            apiVersion: e.WHATSAPP_API_VERSION,
            phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID,
            accessToken: e.WHATSAPP_ACCESS_TOKEN,
          }),
          { name: e.WHATSAPP_OTP_TEMPLATE, language: e.WHATSAPP_OTP_LANGUAGE },
        );
  // Codes go by WhatsApp only: there is no SMS provider, so an SMS fallback would only hide the real error.
  if (e.OTP_CHANNEL === "whatsapp") return whatsapp;
  return new FallbackOtpSender([new StubSmsOtpSender(), whatsapp]);
}
