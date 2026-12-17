/** Buying partners against a real, seeded Postgres: sending an order to Elim and Elim's webhooks. */
import { createHmac } from "node:crypto";
import { http, HttpResponse } from "msw";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server } from "../msw/server";

const url = process.env.TEST_DATABASE_URL;
const ELIM = "https://elim.test/api";
const SECRET = "whsec_test_secret";
if (url) {
  Object.assign(process.env, {
    DATABASE_URL: url,
    PAYSTACK_MODE: "mock",
    WHATSAPP_MODE: "mock",
    JOBS_MODE: "inline",
    ELIM_API_URL: ELIM,
    ELIM_API_KEY: "k",
    ELIM_WEBHOOK_SECRET: SECRET,
    CHINA_WAREHOUSE_NAME: "FaBraH c/o Forwarder",
    CHINA_WAREHOUSE_PHONE: "13800000000",
    CHINA_WAREHOUSE_PROVINCE: "广东省",
    CHINA_WAREHOUSE_CITY: "广州市",
    CHINA_WAREHOUSE_DISTRICT: "白云区",
    CHINA_WAREHOUSE_ADDRESS: "1 Test Rd",
    CHINA_WAREHOUSE_POSTCODE: "510000",
  });
}
const CUSTOMER = "58585858-5858-4858-8858-585858585858";
const STAFF = "59595959-5959-4959-8959-595959595959";

describe.skipIf(!url)("buying partners", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout, confirmPayment } = await import("@/lib/orders/service");
  const admin = await import("@/lib/admin/orders");
  const { handleElimWebhook } = await import("@/lib/partners/elim-webhook");

  async function cleanup() {
    const orders = (await sql`select id from public.orders where user_id = ${CUSTOMER}`).map((o) => o.id as string);
    if (orders.length) {
      await sql`delete from public.notifications where order_id in ${sql(orders)}`;
      await sql`delete from public.payments where order_id in ${sql(orders)}`;
      await sql`delete from public.orders where id in ${sql(orders)}`;
    }
    await sql`delete from public.webhook_events where provider = 'elim' and event_id like 'evt_test_%'`;
    await sql`delete from public.quotes where user_id = ${CUSTOMER}`;
    await sql`delete from public.quote_requests where user_id = ${CUSTOMER}`;
    await sql`delete from auth.users where id in (${CUSTOMER}, ${STAFF})`;
  }

  async function paidOrder() {
    const { quoteId } = await createQuote({ userId: CUSTOMER, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: 10 }] });
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const r = await startCheckout(CUSTOMER, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    await confirmPayment({ reference: r.payment!.reference, status: "success", amountMinor: r.payment!.amountMinor, currency: "GHS", channel: "mobile_money", providerTransactionId: "t", paidAt: null, raw: {} }, { type: "webhook" });
    return r.orderId;
  }

  const signed = (payload: unknown, opts: { secret?: string; ts?: number } = {}) => {
    const raw = JSON.stringify(payload);
    const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
    const sig = `sha256=${createHmac("sha256", opts.secret ?? SECRET).update(`${ts}.${raw}`).digest("hex")}`;
    return handleElimWebhook(raw, { signature: sig, timestamp: ts });
  };
  const update = (id: string, elimOrderId: string, status: string) => ({ id, event: "order.updated", created_at: new Date().toISOString(), data: { order: { id: elimOrderId, platform: "alibaba", status, payment_status: status === "paid" ? "paid" : "unpaid", updated_at: new Date().toISOString() } } });

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${CUSTOMER}, '233241770001'), (${STAFF}, '233241770002')`;
    await sql`update public.users set role = 'staff' where id = ${STAFF}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  let orderId = "";
  const elimId = `ORD${Date.now()}`;

  it("sends a paid order to Elim, shipping to the China warehouse, and records the note for staff", async () => {
    orderId = await paidOrder();
    const created: Array<Record<string, unknown>> = [];
    server.use(
      http.post(`${ELIM}/v1/orders/preview`, () => HttpResponse.json({ data: { goods_amount: "1.00", preview_token: "pt" } })),
      http.post(`${ELIM}/v1/orders`, async ({ request }) => {
        created.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ data: { id: elimId } });
      }),
    );
    await admin.setOrderPartner(orderId, "elim", STAFF);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ platform: "alibaba", idempotency_key: `${orderId}:alibaba`, auto_pay: false, line_items: [{ product_ref: "624596478123", sku_ref: "T01", quantity: 10 }] });
    const [o] = await sql`select partner, partner_order_id from public.orders where id = ${orderId}`;
    expect(o).toEqual({ partner: "elim", partner_order_id: elimId });
    const [ev] = await sql`select note from public.order_events where order_id = ${orderId} order by created_at desc limit 1`;
    expect(ev!.note).toMatch(/approve payment in the Elim dashboard/);

    await expect(admin.setOrderPartner(orderId, "buyeasy", STAFF)).rejects.toThrow(/already sent to elim/);
    // Back to manual keeps the Elim reference.
    await admin.setOrderPartner(orderId, "manual", STAFF);
    expect((await sql`select partner_order_id from public.orders where id = ${orderId}`)[0]!.partner_order_id).toBe(elimId);
    await sql`update public.orders set partner = 'elim' where id = ${orderId}`;
  });

  it("rejects webhooks with a bad signature or an old timestamp", async () => {
    expect((await signed(update("evt_test_bad", elimId, "paid"), { secret: "whsec_other" })).status).toBe(401);
    expect((await signed(update("evt_test_old", elimId, "paid"), { ts: Math.floor(Date.now() / 1000) - 900 })).status).toBe(401);
    expect((await signed({ id: "evt_test_ping", event: "order.updated", data: { test: true } })).body.result).toBe("test");
  });

  it("notes progress, moves the order to Purchased once Elim has paid, and ignores repeats", async () => {
    const pending = await signed(update("evt_test_1", elimId, "pending_payment"));
    expect(pending.body.result).toBe("noted purchasing");
    const paid = await signed(update("evt_test_2", elimId, "paid"));
    expect(paid.body.result).toBe("purchased");
    const [o] = await sql`select status from public.orders where id = ${orderId}`;
    expect(o!.status).toBe("PURCHASED");
    const notes = (await sql`select note, actor_type from public.order_events where order_id = ${orderId} and actor_id = 'elim' order by created_at`).map((r) => r.note as string);
    expect(notes.some((n) => n.includes(`Elim ${elimId}: paid`))).toBe(true);
    expect((await signed(update("evt_test_2", elimId, "paid"))).body.result).toBe("duplicate");
    expect((await signed(update("evt_test_3", "ORD-unknown", "paid"))).body.result).toBe("unknown order");
  });
});
