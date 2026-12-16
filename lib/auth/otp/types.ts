export interface OtpSendResult {
  channel: "whatsapp" | "sms" | "mock";
  providerMessageId?: string;
}

/** Delivers a one-time login code. Supabase Auth generates and verifies the code; we only deliver it. */
export interface OtpSender {
  readonly name: string;
  send(phoneE164: string, code: string): Promise<OtpSendResult>;
}
