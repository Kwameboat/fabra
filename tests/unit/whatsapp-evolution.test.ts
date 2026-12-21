import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { EvolutionOtpSender, NOT_ON_WHATSAPP, NotOnWhatsAppError, otpText, TOO_BUSY } from "@/lib/auth/otp/senders";
import { env } from "@/lib/env";
import { EvolutionClient, humanDelay, SendLimitError, withLink } from "@/lib/whatsapp/evolution";
import { checkEvolutionLimits } from "@/lib/whatsapp/evolution-guard";
import { server } from "../msw/server";

const base = "https://evo.example.com";
const client = new EvolutionClient({ baseUrl: `${base}/`, apiKey: "evo-key", instance: "fabrah" });

describe("EvolutionClient", () => {
  it("sends plain text with the api key, the number without + and a typing delay", async () => {
    let sent: unknown;
    server.use(
      http.post(`${base}/message/sendText/fabrah`, async ({ request }) => {
        expect(request.headers.get("apikey")).toBe("evo-key");
        sent = await request.json();
        return HttpResponse.json({ key: { id: "EVO1" } }, { status: 201 });
      }),
    );
    await expect(client.sendText("+233241234567", "hello", { delayMs: 1200 })).resolves.toEqual({ messageId: "EVO1" });
    expect(sent).toEqual({ number: "233241234567", text: "hello", delay: 1200 });
  });

  it("reads the connection state", async () => {
    server.use(
      http.get(`${base}/instance/connectionState/fabrah`, () =>
        HttpResponse.json({ instance: { instanceName: "fabrah", state: "open" } }),
      ),
    );
    await expect(client.connectionState()).resolves.toBe("open");
  });
});

describe("EvolutionOtpSender", () => {
  it("sends a short code message with no link after the limits pass", async () => {
    let sent: { text?: string; delay?: number } = {};
    const checked: string[] = [];
    server.use(
      http.post(`${base}/message/sendText/fabrah`, async ({ request }) => {
        sent = (await request.json()) as typeof sent;
        return HttpResponse.json({ key: { id: "EVO2" } });
      }),
    );
    const res = await new EvolutionOtpSender(client, async (p) => void checked.push(p)).send("+233241234567", "482913");
    expect(res).toEqual({ channel: "whatsapp", providerMessageId: "EVO2" });
    expect(checked).toEqual(["+233241234567"]);
    expect(sent.text).toBe(otpText("482913"));
    expect(sent.text).not.toMatch(/https?:/);
    expect(sent.delay).toBeGreaterThanOrEqual(800);
  });

  it("says plainly when the number has no WhatsApp", async () => {
    server.use(
      http.post(`${base}/message/sendText/fabrah`, () =>
        HttpResponse.json(
          {
            status: 400,
            error: "Bad Request",
            response: { message: [{ exists: false, jid: "233241234567@s.whatsapp.net", number: "233241234567" }] },
          },
          { status: 400 },
        ),
      ),
    );
    const err = await new EvolutionOtpSender(client).send("+233241234567", "1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotOnWhatsAppError);
    expect((err as Error).message).toBe(NOT_ON_WHATSAPP);
  });

  it("does not send when a safety limit is hit", async () => {
    const limited = async () => {
      throw new SendLimitError("limit");
    };
    const err = await new EvolutionOtpSender(client, limited).send("+233241234567", "1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SendLimitError);
    expect((err as Error).message).toBe(TOO_BUSY);
  });
});

describe("checkEvolutionLimits", () => {
  const e = { ...env(), EVOLUTION_MAX_PER_MINUTE: 10, EVOLUTION_MAX_PER_DAY: 300, EVOLUTION_MAX_PER_NUMBER_PER_DAY: 8 };

  it("checks the per-minute, per-day and per-customer limits", async () => {
    const calls: [string, number, number][] = [];
    await checkEvolutionLimits("+233241234567", e, async (k, l, w) => (calls.push([k, l, w]), { ok: true }));
    expect(calls).toEqual([
      ["wa-evo:minute", 10, 60],
      ["wa-evo:day", 300, 86400],
      ["wa-evo:to:+233241234567", 8, 86400],
    ]);
  });

  it("refuses once any limit is over", async () => {
    const limiter = async (k: string) => ({ ok: !k.startsWith("wa-evo:to:") });
    await expect(checkEvolutionLimits("+233241234567", e, limiter)).rejects.toThrow(/this number today/);
  });
});

describe("helpers", () => {
  it("adds the button link for plain-text providers", () => {
    expect(withLink("Order 12 shipped.", "https://fabrah.app/", "orders/abc")).toBe(
      "Order 12 shipped.\n\nhttps://fabrah.app/orders/abc",
    );
    expect(withLink("Hi", "https://fabrah.app")).toBe("Hi");
  });
  it("waits a human-like random time", () => {
    expect(humanDelay("code", () => 0)).toBe(800);
    expect(humanDelay("update", () => 1)).toBe(5000);
  });
});
