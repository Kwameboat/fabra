import { z } from "zod";
import { toWhatsAppId } from "@/lib/phone";

/**
 * Evolution API (github.com/EvolutionAPI/evolution-api), self-hosted. It links one ordinary WhatsApp
 * number like WhatsApp Web (QR code), so there are no Meta templates or per-message fees, but it is not
 * an official WhatsApp API: WhatsApp can ban a number that sends a lot of automated messages.
 */
export interface EvolutionConfig {
  baseUrl: string;
  apiKey: string;
  instance: string;
  fetchImpl?: typeof fetch;
}

const sendResponse = z.object({ key: z.object({ id: z.string() }) });
const stateResponse = z.object({ instance: z.object({ state: z.string() }) });

export class EvolutionClient {
  constructor(private readonly cfg: EvolutionConfig) {}

  private url(path: string) {
    return `${this.cfg.baseUrl.replace(/\/+$/, "")}/${path}/${encodeURIComponent(this.cfg.instance)}`;
  }

  /** Plain text message. Evolution answers 400 with `"exists":false` when the number has no WhatsApp. */
  async sendText(toE164: string, text: string, opts: { delayMs?: number } = {}): Promise<{ messageId: string }> {
    const res = await (this.cfg.fetchImpl ?? fetch)(this.url("message/sendText"), {
      method: "POST",
      headers: { apikey: this.cfg.apiKey, "Content-Type": "application/json" },
      // `delay`: Evolution shows "typing…" for this long before sending, like a person would.
      body: JSON.stringify({ number: toWhatsAppId(toE164), text, ...(opts.delayMs ? { delay: opts.delayMs } : {}) }),
      signal: AbortSignal.timeout(15_000 + (opts.delayMs ?? 0)),
    });
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Evolution send failed (${res.status}): ${JSON.stringify(json).slice(0, 500)}`);
    return { messageId: sendResponse.parse(json).key.id };
  }

  /** "open" when the linked phone is connected; "close" or "connecting" means scan the QR code again. */
  async connectionState(): Promise<string> {
    const res = await (this.cfg.fetchImpl ?? fetch)(this.url("instance/connectionState"), {
      headers: { apikey: this.cfg.apiKey },
      signal: AbortSignal.timeout(8_000),
    });
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Evolution answered ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
    return stateResponse.parse(json).instance.state;
  }
}

/** Thrown when a safety limit stops a send (see lib/whatsapp/evolution-guard.ts). */
export class SendLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendLimitError";
  }
}

/** Random pause in ms, so messages don't leave at machine speed. */
export function humanDelay(kind: "code" | "update", random: () => number = Math.random): number {
  const [min, max] = kind === "code" ? [800, 1800] : [2000, 5000];
  return Math.round(min + random() * (max - min));
}

/** Template text plus its link, for providers that only send plain text. */
export function withLink(body: string, appUrl: string, path?: string): string {
  if (!path) return body;
  return `${body}\n\n${appUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
