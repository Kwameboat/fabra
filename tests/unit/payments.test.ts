import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { MockPaymentProvider } from "@/lib/payments/mock";
import { PaystackProvider } from "@/lib/payments/paystack";
import { orderNumberLabel, paymentReference, paystackEmail } from "@/lib/payments/reference";
import { signPaystack, verifyPaystackSignature } from "@/lib/payments/signature";
import { server } from "../msw/server";

const SECRET = "sk_test_unit";
const API = "https://api.paystack.co";

describe("Paystack signature", () => {
  const body = JSON.stringify({ event: "charge.success", data: { reference: "FB-1" } });

  it("accepts the HMAC-SHA512 of the raw body", () => {
    expect(verifyPaystackSignature(body, signPaystack(body, SECRET), SECRET)).toBe(true);
  });

  it("rejects missing, wrong, tampered or malformed signatures", () => {
    expect(verifyPaystackSignature(body, null, SECRET)).toBe(false);
    expect(verifyPaystackSignature(body, signPaystack(body, "other"), SECRET)).toBe(false);
    expect(verifyPaystackSignature(body + " ", signPaystack(body, SECRET), SECRET)).toBe(false);
    expect(verifyPaystackSignature(body, "zz", SECRET)).toBe(false);
    expect(verifyPaystackSignature(body, signPaystack(body, SECRET), "")).toBe(false);
  });
});

describe("references", () => {
  it("builds unique, readable references", () => {
    expect(paymentReference(100042, new Uint8Array([0, 1, 2, 3, 4, 31]))).toBe("FB-100042-ABCDE9");
    expect(paymentReference(100042)).toMatch(/^FB-100042-[A-Z2-9]{6}$/);
    expect(paymentReference(1)).not.toBe(paymentReference(1));
    expect(orderNumberLabel(100001)).toBe("FB-100001");
  });

  it("derives a placeholder email for phone-only customers", () => {
    expect(paystackEmail({ email: null, phone: "+233241234567" }, "fabra.example")).toBe("233241234567@noemail.fabra.example");
    expect(paystackEmail({ email: "a@b.co", phone: "+233241234567" }, "fabra.example")).toBe("a@b.co");
  });
});

describe("PaystackProvider", () => {
  const p = new PaystackProvider({ secretKey: SECRET });

  it("initializes a GHS transaction with MoMo and card", async () => {
    let sent: Record<string, unknown> = {};
    server.use(
      http.post(`${API}/transaction/initialize`, async ({ request }) => {
        expect(request.headers.get("authorization")).toBe(`Bearer ${SECRET}`);
        sent = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ status: true, message: "ok", data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc", reference: "FB-1-X" } });
      }),
    );
    const res = await p.initialize({ reference: "FB-1-X", amountMinor: 12_300, currency: "GHS", email: "x@y.z", callbackUrl: "https://fabra.example/checkout/callback" });
    expect(res.authorizationUrl).toBe("https://checkout.paystack.com/abc");
    expect(sent).toMatchObject({ amount: 12_300, currency: "GHS", reference: "FB-1-X", channels: ["mobile_money", "card"] });
  });

  it("verifies a transaction", async () => {
    server.use(
      http.get(`${API}/transaction/verify/FB-1-X`, () =>
        HttpResponse.json({ status: true, message: "ok", data: { id: 99, status: "success", reference: "FB-1-X", amount: 12_300, currency: "GHS", channel: "mobile_money", paid_at: "2026-12-16T10:00:00.000Z" } }),
      ),
    );
    const v = await p.verify("FB-1-X");
    expect(v).toMatchObject({ status: "success", amountMinor: 12_300, currency: "GHS", channel: "mobile_money", providerTransactionId: "99" });
    expect(v.paidAt?.toISOString()).toBe("2026-12-16T10:00:00.000Z");
  });

  it("maps unknown statuses to pending", async () => {
    server.use(
      http.get(`${API}/transaction/verify/R2`, () => HttpResponse.json({ status: true, message: "ok", data: { id: 1, status: "ongoing", reference: "R2", amount: 1, currency: "GHS" } })),
    );
    expect((await p.verify("R2")).status).toBe("pending");
  });

  it("refunds, full or partial", async () => {
    let sent: Record<string, unknown> = {};
    server.use(
      http.post(`${API}/refund`, async ({ request }) => {
        sent = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ status: true, message: "queued", data: { id: 7, status: "pending" } });
      }),
    );
    expect(await p.refund({ providerTransactionId: "99", amountMinor: 500, currency: "GHS", reason: "out of stock" })).toEqual({ providerRefundId: "7", status: "pending" });
    expect(sent).toMatchObject({ transaction: "99", amount: 500 });
  });

  it("surfaces API errors", async () => {
    server.use(http.get(`${API}/transaction/verify/bad`, () => HttpResponse.json({ status: false, message: "Transaction reference not found" }, { status: 400 })));
    await expect(p.verify("bad")).rejects.toThrow(/Transaction reference not found/);
    server.use(http.get(`${API}/transaction/verify/off`, () => HttpResponse.json({ status: false, message: "nope", data: null })));
    await expect(p.verify("off")).rejects.toThrow(/nope/);
  });
});

describe("MockPaymentProvider", () => {
  const rows = new Map<string, { amountMinor: number; currency: string; outcome: "success" | "failed" | null }>();
  const p = new MockPaymentProvider({ lookup: async (r) => rows.get(r) ?? null });

  it("sends customers to the dev checkout and verifies the outcome chosen there", async () => {
    expect((await p.initialize({ reference: "R1", amountMinor: 1, currency: "GHS", email: "e", callbackUrl: "c" })).authorizationUrl).toBe("/dev/checkout?reference=R1");
    rows.set("R1", { amountMinor: 5000, currency: "GHS", outcome: null });
    expect((await p.verify("R1")).status).toBe("pending");
    rows.set("R1", { amountMinor: 5000, currency: "GHS", outcome: "success" });
    expect(await p.verify("R1")).toMatchObject({ status: "success", amountMinor: 5000, channel: "mobile_money" });
    rows.set("R1", { amountMinor: 5000, currency: "GHS", outcome: "failed" });
    expect((await p.verify("R1")).status).toBe("failed");
    await expect(p.verify("nope")).rejects.toThrow(/not found/);
    expect((await p.refund({ providerTransactionId: "t", currency: "GHS", reason: "r" })).status).toBe("processed");
  });
});
