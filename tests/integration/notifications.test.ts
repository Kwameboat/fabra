/** WhatsApp updates, the delivery-status webhook, quote/FX sweeps and receipts against a real Postgres. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.PAYSTACK_MODE = "mock";
  process.env.WHATSAPP_MODE = "mock";
  process.env.JOBS_MODE = "inline";
}
const C = "88888888-8888-4888-8888-888888888888";
const OPTOUT = "99999999-9999-4999-8999-999999999999";

describe.skipIf(!url)("WhatsApp notifications and jobs", async () => {
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout, confirmPayment, transitionOrder } = await import("@/lib/orders/service");
  const { setBalanceDue } = await import("@/lib/admin/orders");
  const { handleWhatsAppWebhook, verifySubscription } = await import("@/lib/whatsapp/webhook");
  const { signMeta, MOCK_WHATSAPP_APP_SECRET, MOCK_WHATSAPP_VERIFY_TOKEN } = await import("@/lib/whatsapp/signature");
  const { sweepQuotes, refreshFxHourly } = await import("@/lib/jobs/sweeps");
  const { loadReceipt } = await import("@/lib/receipts/service");
  const { buildReceiptPdf } = await import("@/lib/receipts/pdf");
  const { runTx, afterCommit } = await import("@/lib/db/tx");

  const users = [C, OPTOUT];
  async function cleanup() {
    const orders = (await sql`select id from public.orders where user_id in ${sql(users)}`).map((o) => o.id as string);
    await sql`delete from public.notifications where user_id in ${sql(users)}`;
    if (orders.length) {
      await sql`delete from public.payments where order_id in ${sql(orders)}`;
      await sql`delete from public.orders where id in ${sql(orders)}`;
    }
    await sql`delete from public.quotes where user_id in ${sql(users)}`;
    await sql`delete from public.fx_rates where source = 'manual' and set_by is null and rate = 9.9`;
    await sql`delete from auth.users where id in ${sql(users)}`;
  }

  async function checkout(userId: string) {
    const { quoteId } = await createQuote({ userId, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: 5 }] });
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const r = await startCheckout(userId, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    return { quoteId, ...r };
  }
  async function pay(r: { payment?: { reference: string; amountMinor: number } }) {
    return confirmPayment({ reference: r.payment!.reference, status: "success", amountMinor: r.payment!.amountMinor, currency: "GHS", channel: "mobile_money", providerTransactionId: "t", paidAt: null, raw: {} }, { type: "webhook" });
  }
  const notes = (orderId: string) => sql`select template, status, body, params, provider_message_id from public.notifications where order_id = ${orderId} order by created_at`;

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${C}, '233241330001'), (${OPTOUT}, '233241330002')`;
    await sql`update public.users set whatsapp_opt_in = false where id = ${OPTOUT}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  let orderId = "";
  let reference = "";

  it("sends payment_confirmed with a receipt link once the payment commits", async () => {
    const r = await checkout(C);
    orderId = r.orderId;
    reference = r.payment!.reference;
    expect(await notes(orderId)).toHaveLength(0);
    await pay(r);
    const rows = await notes(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ template: "payment_confirmed", status: "mock" });
    expect(rows[0]!.body).toMatch(/\/receipts\/.+\?sig=/);
    expect(rows[0]!.params._button).toBe(`orders/${orderId}`);
    // A repeated webhook doesn't send it again.
    await pay(r);
    expect(await notes(orderId)).toHaveLength(1);
  });

  it("sends the matching template for each status and skips statuses without one", async () => {
    await transitionOrder(orderId, "PURCHASING", { type: "staff" });
    await transitionOrder(orderId, "PURCHASED", { type: "staff" });
    await transitionOrder(orderId, "AT_CHINA_WAREHOUSE", { type: "staff" });
    await transitionOrder(orderId, "QC_DONE", { type: "staff" });
    await transitionOrder(orderId, "IN_BATCH", { type: "staff" });
    const templates = (await notes(orderId)).map((n) => n.template);
    expect(templates).toEqual(["payment_confirmed", "order_purchased", "order_received", "qc_ready"]);
  });

  it("sends balance_due when staff raise a balance, not when they lower it", async () => {
    const [staff] = await sql`select id from public.users where role in ('staff', 'admin') limit 1`;
    await setBalanceDue(orderId, 2500, "seller raised the price", staff!.id);
    await setBalanceDue(orderId, 1000, "partly waived", staff!.id);
    const balance = (await notes(orderId)).filter((n) => n.template === "balance_due");
    expect(balance).toHaveLength(1);
    expect(balance[0]!.body).toContain("seller raised the price");
  });

  it("sends nothing to customers who turned WhatsApp updates off", async () => {
    const r = await checkout(OPTOUT);
    await pay(r);
    expect(await notes(r.orderId)).toHaveLength(0);
  });

  it("runs afterCommit callbacks only after a commit", async () => {
    const ran: string[] = [];
    await runTx(async (tx) => afterCommit(tx, async () => void ran.push("ok")));
    await expect(
      runTx(async (tx) => {
        afterCommit(tx, async () => void ran.push("rolled back"));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(ran).toEqual(["ok"]);
  });

  describe("delivery-status webhook", () => {
    const send = (payload: unknown, secret = MOCK_WHATSAPP_APP_SECRET) => {
      const raw = JSON.stringify(payload);
      return handleWhatsAppWebhook(raw, signMeta(raw, secret));
    };
    const statusPayload = (id: string, status: string, errors?: unknown[]) => ({
      object: "whatsapp_business_account",
      entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", statuses: [{ id, status, timestamp: "1", recipient_id: "233241330001", ...(errors ? { errors } : {}) }] } }] }],
    });

    it("answers the verification handshake only with the right token", () => {
      expect(verifySubscription(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": MOCK_WHATSAPP_VERIFY_TOKEN, "hub.challenge": "42" }))).toBe("42");
      expect(verifySubscription(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42" }))).toBeNull();
    });

    it("rejects bad signatures and payloads", async () => {
      expect((await send(statusPayload("x", "sent"), "wrong")).status).toBe(401);
      const raw = "not json";
      expect((await handleWhatsAppWebhook(raw, signMeta(raw, MOCK_WHATSAPP_APP_SECRET))).status).toBe(400);
    });

    it("moves statuses forward only and records failures", async () => {
      await sql`update public.notifications set status = 'sent', provider_message_id = 'wamid.A' where order_id = ${orderId} and template = 'order_purchased'`;
      await sql`update public.notifications set status = 'sent', provider_message_id = 'wamid.B' where order_id = ${orderId} and template = 'qc_ready'`;
      expect((await send(statusPayload("wamid.A", "read"))).body.updated).toBe(1);
      expect((await send(statusPayload("wamid.A", "delivered"))).body.updated).toBe(0); // late, older status
      expect((await send(statusPayload("wamid.A", "failed"))).body.updated).toBe(0);
      expect((await send(statusPayload("wamid.B", "failed", [{ code: 131026, title: "Message undeliverable" }]))).body.updated).toBe(1);
      const rows = await sql`select provider_message_id, status, error from public.notifications where provider_message_id in ('wamid.A', 'wamid.B') order by provider_message_id`;
      expect(rows.map((r) => [r.status, r.error])).toEqual([
        ["read", null],
        ["failed", "Message undeliverable"],
      ]);
    });
  });

  describe("receipts", () => {
    it("loads a successful payment's receipt and renders it", async () => {
      const r = await loadReceipt(reference);
      expect(r?.userId).toBe(C);
      expect(r!.data.lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(r!.data.totalMinor);
      const pdf = await buildReceiptPdf(r!.data);
      expect(pdf.byteLength).toBeGreaterThan(1000);
      expect(await loadReceipt("FB-0-missing")).toBeNull();
    });
  });

  describe("scheduled jobs", () => {
    it("reminds once before expiry, expires quotes and cancels unpaid orders after the grace period", async () => {
      const r = await checkout(C);
      const now = Date.now();
      // Quote created 23 h ago and expires in 90 min: due for a reminder.
      await sql`update public.quotes set created_at = ${new Date(now - 23 * 3600e3)}, expires_at = ${new Date(now + 90 * 60e3)} where id = ${r.quoteId}`;
      const first = await sweepQuotes(new Date(now));
      expect(first.reminded).toBeGreaterThanOrEqual(1);
      const reminders = await sql`select template, params, body from public.notifications where template = 'quote_expiring' and params->>'quoteId' = ${r.quoteId}`;
      expect(reminders).toHaveLength(1);
      expect(reminders[0]!.params._button).toBe(`checkout/${r.quoteId}`);
      await sweepQuotes(new Date(now));
      expect(await sql`select 1 from public.notifications where template = 'quote_expiring' and params->>'quoteId' = ${r.quoteId}`).toHaveLength(1);

      // Expired 10 minutes ago: quote expires, order stays (payment may be in flight).
      await sweepQuotes(new Date(now + 100 * 60e3));
      expect((await sql`select status from public.quotes where id = ${r.quoteId}`)[0]!.status).toBe("expired");
      expect((await sql`select status from public.orders where id = ${r.orderId}`)[0]!.status).toBe("AWAITING_PAYMENT");

      // Past the 30-minute grace: cancelled.
      const late = await sweepQuotes(new Date(now + 125 * 60e3));
      expect(late.cancelled).toBeGreaterThanOrEqual(1);
      expect((await sql`select status from public.orders where id = ${r.orderId}`)[0]!.status).toBe("CANCELLED");
    });

    it("refreshes FX hourly but keeps a recent manual rate", async () => {
      await sql`insert into public.fx_rates (base, quote, rate, source) values ('USD', 'GHS', 9.9, 'manual')`;
      const r = await refreshFxHourly();
      expect(r.held).toEqual(["USD_GHS"]);
      expect(r.stored).toEqual(["CNY_GHS"]);
      const [latest] = await sql`select rate, source from public.fx_rates where base = 'USD' and quote = 'GHS' order by fetched_at desc limit 1`;
      expect(latest!.source).toBe("manual");
    });
  });
});
