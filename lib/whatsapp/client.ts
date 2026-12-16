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

  /** Free-form text. Meta only allows this within 24 hours of the customer's last message. */
  async sendText(toE164: string, body: string): Promise<{ messageId: string }> {
    const json = await this.post("messages", {
      messaging_product: "whatsapp",
      to: toWhatsAppId(toE164),
      type: "text",
      text: { body: body.slice(0, MAX_TEXT), preview_url: true },
    });
    return { messageId: sendResponse.parse(json).messages[0]!.id };
  }

  /** Shows the customer blue ticks on their message. Best effort. */
  async markRead(waMessageId: string): Promise<void> {
    await this.post("messages", { messaging_product: "whatsapp", status: "read", message_id: waMessageId });
  }

  /** Downloads an inbound media file (photo) by its media id. */
  async downloadMedia(mediaId: string, maxBytes: number): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const f = this.cfg.fetchImpl ?? fetch;
    const headers = { Authorization: `Bearer ${this.cfg.accessToken}` };
    const metaRes = await f(`https://graph.facebook.com/${this.cfg.apiVersion}/${encodeURIComponent(mediaId)}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!metaRes.ok) throw new Error(`WhatsApp media lookup failed (${metaRes.status})`);
    const meta = mediaResponse.parse(await metaRes.json());
    if (meta.file_size && meta.file_size > maxBytes) throw new Error("media too large");
    // The media URL is only served to the token holder, so it must be on Meta's host.
    if (!/^https:\/\/([a-z0-9-]+\.)*(fbsbx|facebook|whatsapp)\.(com|net)\//.test(meta.url)) throw new Error("unexpected media host");
    const res = await f(meta.url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`WhatsApp media download failed (${res.status})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error("media too large");
    return { bytes, mimeType: meta.mime_type };
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const url = `https://graph.facebook.com/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/${path}`;
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`WhatsApp request failed (${res.status}): ${JSON.stringify(json).slice(0, 500)}`);
    return json;
  }
}

/** WhatsApp's limit for a text message body. */
export const MAX_TEXT = 4096;
const mediaResponse = z.object({ url: z.string().url(), mime_type: z.string(), file_size: z.number().optional() });
