import { logger } from "@/lib/logger";
import type { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import { humanDelay, SendLimitError, type EvolutionClient } from "@/lib/whatsapp/evolution";
import type { OtpSender, OtpSendResult } from "./types";

export const OTP_TEMPLATE = "otp_code";

/** Shown to the person when Meta says the number can't get WhatsApp messages. */
export const NOT_ON_WHATSAPP = "This number doesn't seem to use WhatsApp. Enter the number you have WhatsApp on.";

/**
 * "This number can't receive it": Meta codes 131026 (not on WhatsApp / old app), 131030 (test number:
 * recipient not on the allowed list), 1013 (invalid user); Evolution API answers `"exists":false`.
 */
const UNDELIVERABLE = /"code":\s*(131026|131030|1013)\b|"exists":\s*false/;

function rethrow(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  throw UNDELIVERABLE.test(msg) ? new NotOnWhatsAppError(msg) : err;
}

/** Login code text when the provider sends plain messages (Evolution). Same wording as Meta's template. */
export function otpText(code: string): string {
  return `*${code}* is your FaBraH verification code. It expires in 10 minutes. For your security, do not share this code.`;
}

/** Shown when a WhatsApp safety limit holds a code back. */
export const TOO_BUSY = "Too many codes are going out right now. Please wait a minute and try again.";

/** Thrown when the code can't reach this number on WhatsApp, so the login page can say why. */
export class NotOnWhatsAppError extends Error {
  constructor(cause: string) {
    super(NOT_ON_WHATSAPP);
    this.name = "NotOnWhatsAppError";
    this.cause = cause;
  }
}

/** Default: WhatsApp authentication template with a copy-code button. */
export class WhatsAppOtpSender implements OtpSender {
  readonly name = "whatsapp";
  constructor(
    private readonly client: Pick<WhatsAppCloudClient, "sendTemplate">,
    private readonly template: { name: string; language: string } = { name: OTP_TEMPLATE, language: "en" },
  ) {}

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    const { messageId } = await this.client
      .sendTemplate({
        toE164: phoneE164,
        template: this.template.name,
        language: this.template.language,
        components: [
          { type: "body", parameters: [{ type: "text", text: code }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
        ],
      })
      .catch(rethrow);
    return { channel: "whatsapp", providerMessageId: messageId };
  }
}

/**
 * Evolution API: the code as a short plain WhatsApp message (no links) from the linked number, only to
 * someone who just asked for it, after the safety limits pass and a short human-like pause.
 */
export class EvolutionOtpSender implements OtpSender {
  readonly name = "whatsapp-evolution";
  constructor(
    private readonly client: Pick<EvolutionClient, "sendText">,
    private readonly checkLimits: (phoneE164: string) => Promise<void> = async () => {},
  ) {}

  async send(phoneE164: string, code: string): Promise<OtpSendResult> {
    try {
      await this.checkLimits(phoneE164);
    } catch (err) {
      throw err instanceof SendLimitError ? new SendLimitError(TOO_BUSY) : err;
    }
    const { messageId } = await this.client
      .sendText(phoneE164, otpText(code), { delayMs: humanDelay("code") })
      .catch(rethrow);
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
