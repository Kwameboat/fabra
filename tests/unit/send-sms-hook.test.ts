import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_ON_WHATSAPP, NotOnWhatsAppError } from "@/lib/auth/otp/senders";
import { signStandardWebhook } from "@/lib/auth/standard-webhooks";
import { resetEnvCache } from "@/lib/env";

const send = vi.fn();
vi.mock("@/lib/auth/otp", () => ({ getOtpSender: () => ({ name: "test", send }) }));

const { POST } = await import("@/app/api/auth/send-sms-hook/route");

const secret = `v1,whsec_${Buffer.from("hook-secret").toString("base64")}`;

function request(payload: unknown, opts: { sign?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  return new Request("http://localhost/api/auth/send-sms-hook", {
    method: "POST",
    body,
    headers: {
      "webhook-id": "msg_1",
      "webhook-timestamp": String(ts),
      "webhook-signature": opts.sign === false ? "v1,bad" : signStandardWebhook(secret, "msg_1", ts, body),
    },
  });
}

beforeEach(() => {
  process.env.SEND_SMS_HOOK_SECRET = secret;
  resetEnvCache();
  send.mockReset();
});
afterEach(() => {
  delete process.env.SEND_SMS_HOOK_SECRET;
  resetEnvCache();
});

const valid = { user: { id: "u1", phone: "233241234567" }, sms: { otp: "123456" } };

describe("POST /api/auth/send-sms-hook", () => {
  it("delivers the code to the E.164 phone", async () => {
    send.mockResolvedValue({ channel: "mock" });
    const res = await POST(request(valid));
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledWith("+233241234567", "123456");
  });

  it("rejects bad signatures without sending", async () => {
    const res = await POST(request(valid, { sign: false }));
    expect(res.status).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads", async () => {
    const res = await POST(request({ user: { id: "u1" } }));
    expect(res.status).toBe(400);
  });

  it("rejects invalid phone numbers", async () => {
    const res = await POST(request({ ...valid, user: { id: "u1", phone: "12345" } }));
    expect(res.status).toBe(400);
  });

  it("returns a Supabase-style error when delivery fails", async () => {
    send.mockRejectedValue(new Error("down"));
    const res = await POST(request(valid));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { http_code: 502 } });
  });

  it("tells the person when the number is not on WhatsApp", async () => {
    send.mockRejectedValue(new NotOnWhatsAppError("code 131026"));
    const res = await POST(request(valid));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { http_code: 422, message: NOT_ON_WHATSAPP } });
  });
});

describe("POST /api/auth/send-sms-hook without a secret", () => {
  it("refuses to run", async () => {
    delete process.env.SEND_SMS_HOOK_SECRET;
    resetEnvCache();
    const res = await POST(request(valid));
    expect(res.status).toBe(500);
    expect(send).not.toHaveBeenCalled();
  });
});
