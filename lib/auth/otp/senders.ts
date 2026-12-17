import { logger } from "@/lib/logger";
import type { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import type { OtpSender, OtpSendResult } from "./types";

export const OTP_TEMPLATE = "otp_code";

/** Default: WhatsApp authentication template with a copy-code button. */
export class WhatsAppOtpSender implements OtpSender {
  readonly name = "whatsapp";
  constructor(private readonly client: Pick<WhatsAppCloudClient, "sendTemplate">) {}

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    const { messageId } = await this.client.sendTemplate({
      toE164: phoneE164,
      template: OTP_TEMPLATE,
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    });
    return { channel: "whatsapp", providerMessageId: messageId };
  }
}

/**
 * SMS fallback. Stub until an SMS provider (e.g. a Ghanaian bulk-SMS gateway) is chosen:
 * implement `send` against that provider's API and add its env vars.
 */
export class StubSmsOtpSender implements OtpSender {
  readonly name = "sms-stub";
  async send(phoneE164: string): Promise<OtpSendResult> {
    logger.warn({ phone: phoneE164 }, "SMS OTP provider not configured (stub). Code not delivered.");
    throw new Error("SMS provider not configured");
  }
}

export type MockOtpSink = (msg: { phoneE164: string; code: string; body: string }) => Promise<void> | void;

/** Dev/test sender: records the code (dev WhatsApp inbox) instead of sending it. */
export class MockOtpSender implements OtpSender {
  readonly name = "mock";
  constructor(private readonly sink: MockOtpSink) {}

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    const body = `${code} is your FaBraH verification code. For your security, do not share this code.`;
    await this.sink({ phoneE164, code, body });
    logger.info({ phone: phoneE164 }, "Mock OTP recorded in dev inbox");
    return { channel: "mock" };
  }
}

/** Tries each sender in order; first success wins (e.g. WhatsApp, then SMS). */
export class FallbackOtpSender implements OtpSender {
  readonly name: string;
  constructor(private readonly senders: OtpSender[]) {
    if (senders.length === 0) throw new Error("FallbackOtpSender needs at least one sender");
    this.name = senders.map((s) => s.name).join(">");
  }

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    let lastError: unknown;
    for (const sender of this.senders) {
      try {
        return await sender.send(phoneE164, code);
      } catch (err) {
        lastError = err;
        logger.warn({ sender: sender.name, err: (err as Error).message }, "OTP sender failed, trying next");
      }
    }
    throw lastError instanceof Error ? lastError : new Error("All OTP senders failed");
  }
}
