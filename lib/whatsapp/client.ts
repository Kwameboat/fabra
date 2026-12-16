import { z } from "zod";
import { toWhatsAppId } from "@/lib/phone";

/**
 * Minimal Meta WhatsApp Cloud API client (official API only).
 * M5 adds the template registry, status webhooks and notification logging on top of this.
 */
export interface TemplateComponent {
  type: "body" | "button" | "header";
  sub_type?: "url" | "quick_reply" | "copy_code";
  index?: string;
  parameters: Array<{ type: "text"; text: string } | { type: "image"; image: { link: string } }>;
}

export interface SendTemplateInput {
  toE164: string;
  template: string;
  language?: string;
  components: TemplateComponent[];
}

const sendResponse = z.object({
  messages: z.array(z.object({ id: z.string() })).min(1),
});

export interface WhatsAppConfig {
  apiVersion: string;
  phoneNumberId: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}

export class WhatsAppCloudClient {
  constructor(private readonly cfg: WhatsAppConfig) {}

  async sendTemplate(input: SendTemplateInput): Promise<{ messageId: string }> {
    const url = `https://graph.facebook.com/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/messages`;
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: toWhatsAppId(input.toE164),
        type: "template",
        template: { name: input.template, language: { code: input.language ?? "en" }, components: input.components },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`WhatsApp send failed (${res.status}): ${JSON.stringify(json).slice(0, 500)}`);
    }
    return { messageId: sendResponse.parse(json).messages[0]!.id };
  }
}
