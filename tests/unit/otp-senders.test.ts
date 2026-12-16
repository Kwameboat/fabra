import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { FallbackOtpSender, MockOtpSender, StubSmsOtpSender, WhatsAppOtpSender } from "@/lib/auth/otp/senders";
import type { OtpSender } from "@/lib/auth/otp/types";
import { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import { server } from "../msw/server";

const client = new WhatsAppCloudClient({ apiVersion: "v23.0", phoneNumberId: "123", accessToken: "test-token" });

describe("WhatsAppOtpSender", () => {
  it("sends the otp_code authentication template with a copy-code button", async () => {
    let sent: unknown;
    server.use(
      http.post("https://graph.facebook.com/v23.0/123/messages", async ({ request }) => {
        expect(request.headers.get("authorization")).toBe("Bearer test-token");
        sent = await request.json();
        return HttpResponse.json({ messages: [{ id: "wamid.1" }] });
      }),
    );
    const result = await new WhatsAppOtpSender(client).send("+233241234567", "482913");
    expect(result).toEqual({ channel: "whatsapp", providerMessageId: "wamid.1" });
    expect(sent).toMatchObject({
      to: "233241234567",
      type: "template",
      template: {
        name: "otp_code",
        components: [
          { type: "body", parameters: [{ text: "482913" }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ text: "482913" }] },
        ],
      },
    });
  });

  it("throws on API errors", async () => {
    server.use(http.post("https://graph.facebook.com/v23.0/123/messages", () => HttpResponse.json({ error: { message: "bad" } }, { status: 400 })));
    await expect(new WhatsAppOtpSender(client).send("+233241234567", "1")).rejects.toThrow(/400/);
  });
});

describe("MockOtpSender", () => {
  it("records the code instead of sending", async () => {
    const sink = vi.fn();
    const res = await new MockOtpSender(sink).send("+233241234567", "111222");
    expect(res.channel).toBe("mock");
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ phoneE164: "+233241234567", code: "111222", body: expect.stringContaining("111222") }));
  });
});

describe("FallbackOtpSender", () => {
  const failing: OtpSender = { name: "fail", send: () => Promise.reject(new Error("down")) };
  const ok: OtpSender = { name: "ok", send: () => Promise.resolve({ channel: "sms" }) };

  it("falls back to the next sender", async () => {
    await expect(new FallbackOtpSender([failing, ok]).send("+233241234567", "1")).resolves.toEqual({ channel: "sms" });
  });
  it("throws when all fail", async () => {
    await expect(new FallbackOtpSender([failing, new StubSmsOtpSender()]).send("+233241234567", "1")).rejects.toThrow(/SMS provider/);
  });
  it("needs at least one sender", () => {
    expect(() => new FallbackOtpSender([])).toThrow();
  });
  it("names the chain", () => {
    expect(new FallbackOtpSender([failing, ok]).name).toBe("fail>ok");
  });
});
