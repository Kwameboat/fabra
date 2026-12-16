/**
 * Checkout -> payment -> order flow against a real, seeded Postgres (see rls.test.ts).
 * Uses the mock payment provider and delivers webhooks through the real handler.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.PAYSTACK_MODE = "mock";
}
const A = "33333333-3333-4333-8333-333333333333";
const B = "44444444-4444-4444-8444-444444444444";
const TSHIRT = { platform: "1688" as const, productId: "624596478123", skuId: "T12", quantity: 10 };

describe.skipIf(!url)("orders, payments and webhooks", async () => {
  // Money columns are bigint; read them as numbers like the app does.
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout, confirmPayment, transitionOrder, CheckoutError } = await import("@/lib/orders/service");
  const { handlePaystackWebhook } = await import("@/lib/payments/webhook");
  const { MOCK_WEBHOOK_SECRET } = await import("@/lib/payments");
  const { signPaystack } = await import("@/lib/payments/signature");
  const { createAddress } = await import("@/lib/addresses/service");
  const { addToCart, listCart } = await import("@/lib/cart/service");
  const { deleteAccount, exportUserData, AccountError } = await import("@/lib/account/service");
  const { TransitionError } = await import("@/lib/orders/state-machine");

  async function cleanup() {
    for (const id of [A, B]) {
      const orders = await sql`select id from public.orders where user_id = ${id}`;
      const ids = orders.map((o) => o.id as string);
      if (ids.length) {
        await sql`delete from public.notifications where order_id in ${sql(ids)}`;
        await sql`delete from public.payments where order_id in ${sql(ids)}`;
        await sql`delete from public.orders where id in ${sql(ids)}`;
      }
      await sql`delete from public.quotes where user_id = ${id}`;
      await sql`delete from public.quote_requests where user_id = ${id}`;
      await sql`delete from auth.users where id = ${id}`;
    }
  }

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${A}, '233241110001'), (${B}, '233241110002')`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  async function deliver(event: string, reference: string, sig?: string) {
    const [p] = await sql`select amount_minor from public.payments where reference = ${reference}`;
    const body = JSON.stringify({ event, data: { id: `evt_${reference}`, reference, amount: p?.amount_minor, currency: "GHS" } });
    return handlePaystackWebhook(body, sig ?? signPaystack(body, MOCK_WEBHOOK_SECRET));
  }
  const choose = (reference: string, outcome: "success" | "failed") =>
    sql`update public.payments set raw = coalesce(raw, '{}'::jsonb) || ${sql.json({ mockOutcome: outcome })} where reference = ${reference}`;

  let quoteId = "";
  let orderId = "";
  let firstRef = "";
  let paidRef = "";

  it("claims an anonymous quote and opens an order awaiting payment (pickup)", async () => {
    ({ quoteId } = await createQuote({ userId: null, method: "air", lines: [TSHIRT] }));
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const res = await startCheckout(A, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    orderId = res.orderId;
    firstRef = res.payment!.reference;
    expect(firstRef).toMatch(new RegExp(`^FB-${res.orderNumber}-[A-Z2-9]{6}$`));
    const [q] = await sql`select user_id, total_minor from public.quotes where id = ${quoteId}`;
    expect(q!.user_id).toBe(A);
    const [o] = await sql`select status, total_minor, delivery_fee_minor from public.orders where id = ${orderId}`;
    expect(o).toMatchObject({ status: "AWAITING_PAYMENT", total_minor: q!.total_minor, delivery_fee_minor: 0 });
    expect(res.payment!.amountMinor).toBe(q!.total_minor);
    const items = await sql`select count(*)::int as n from public.order_items where order_id = ${orderId}`;
    expect(items[0]!.n).toBe(1);
  });

  it("someone else can't take over the quote", async () => {
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    await expect(startCheckout(B, quoteId, { method: "pickup", pickupLocationId: pickup!.id })).rejects.toBeInstanceOf(CheckoutError);
  });

  it("re-checkout reuses the order; delivery adds the regional fee", async () => {
    const addr = await createAddress(A, { label: null, region: "Greater Accra", city: "Accra", area: null, landmark: null, gpsCode: null, phone: "+233241110001" });
    const res = await startCheckout(A, quoteId, { method: "delivery", addressId: addr.id });
    expect(res.orderId).toBe(orderId);
    paidRef = res.payment!.reference;
    expect(paidRef).not.toBe(firstRef);
    const [o] = await sql`select o.total_minor, o.delivery_fee_minor, q.total_minor as quote_total from public.orders o join public.quotes q on q.id = o.quote_id where o.id = ${orderId}`;
    expect(o!.delivery_fee_minor).toBe(3100); // GH₵30 + payment fee, rounded up
    expect(o!.total_minor).toBe(o!.quote_total + 3100);
    expect(res.payment!.amountMinor).toBe(o!.total_minor);
  });

  it("rejects a delivery address that isn't yours", async () => {
    const other = await createAddress(B, { label: null, region: "Volta", city: "Ho", area: null, landmark: null, gpsCode: null, phone: "+233241110002" });
    await expect(startCheckout(A, quoteId, { method: "delivery", addressId: other.id })).rejects.toThrow(/delivery address/);
  });

  it("webhooks need a valid signature", async () => {
    const res = await deliver("charge.success", paidRef, "deadbeef");
    expect(res.status).toBe(401);
    expect((await handlePaystackWebhook("not json", signPaystack("not json", MOCK_WEBHOOK_SECRET))).status).toBe(400);
  });

  it("a failed charge leaves the order awaiting payment", async () => {
    await choose(firstRef, "failed");
    const res = await deliver("charge.failed", firstRef);
    expect(res.body.result).toBe("failed");
    const [o] = await sql`select status from public.orders where id = ${orderId}`;
    expect(o!.status).toBe("AWAITING_PAYMENT");
  });

  it("a verified successful charge marks the order PAID, once", async () => {
    await addToCart(A, { platform: TSHIRT.platform, productId: TSHIRT.productId, skuId: TSHIRT.skuId, quantity: 2 });
    await addToCart(A, { platform: "1688", productId: "624596478123", skuId: "T00", quantity: 2 });
    await choose(paidRef, "success");
    const first = await deliver("charge.success", paidRef);
    expect(first).toEqual({ status: 200, body: { ok: true, result: "paid" } });
    const again = await deliver("charge.success", paidRef);
    expect(again.body.result).toBe("duplicate");

    const [o] = await sql`select status, paid_at, balance_due_minor from public.orders where id = ${orderId}`;
    expect(o!.status).toBe("PAID");
    expect(o!.paid_at).toBeTruthy();
    expect(o!.balance_due_minor).toBe(0);
    const [q] = await sql`select status from public.quotes where id = ${quoteId}`;
    expect(q!.status).toBe("converted");
    const events = await sql`select from_status, to_status, actor_type from public.order_events where order_id = ${orderId} order by created_at`;
    expect(events.map((e) => `${e.from_status}>${e.to_status}:${e.actor_type}`)).toEqual(["QUOTED>AWAITING_PAYMENT:customer", "AWAITING_PAYMENT>PAID:webhook"]);
    // The bought option left the cart; the other one stayed.
    expect((await listCart(A)).map((c) => c.skuId)).toEqual(["T00"]);
  });

  it("the callback path is idempotent too", async () => {
    const v = { reference: paidRef, status: "success" as const, amountMinor: 1, currency: "GHS", channel: null, providerTransactionId: "x", paidAt: null, raw: {} };
    expect((await confirmPayment(v, { type: "customer" })).outcome).toBe("already");
    expect((await confirmPayment({ ...v, reference: "nope" }, { type: "customer" })).outcome).toBe("unknown");
  });

  it("a paid order can't be checked out again", async () => {
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const res = await startCheckout(A, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    expect(res).toEqual({ orderId, orderNumber: expect.any(Number) });
  });

  it("flags amount mismatches and second payments instead of trusting them", async () => {
    const { quoteId: q2 } = await createQuote({ userId: B, method: "air", lines: [TSHIRT] });
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const r = await startCheckout(B, q2, { method: "pickup", pickupLocationId: pickup!.id });
    const ref = r.payment!.reference;
    const base = { reference: ref, status: "success" as const, currency: "GHS", channel: "card", providerTransactionId: "t", paidAt: null, raw: {} };
    expect((await confirmPayment({ ...base, amountMinor: r.payment!.amountMinor - 100 }, { type: "webhook" })).outcome).toBe("mismatch");
    expect((await confirmPayment({ ...base, amountMinor: r.payment!.amountMinor, currency: "NGN" }, { type: "webhook" })).outcome).toBe("mismatch");
    const [o] = await sql`select status from public.orders where id = ${r.orderId}`;
    expect(o!.status).toBe("AWAITING_PAYMENT");

    // Account deletion cancels unpaid orders and anonymises the profile.
    await deleteAccount(B);
    const [u] = await sql`select phone, deleted_at from public.users where id = ${B}`;
    expect(u!.phone).toBe(`deleted:${B}`);
    expect(u!.deleted_at).toBeTruthy();
    const [o2] = await sql`select status from public.orders where id = ${r.orderId}`;
    expect(o2!.status).toBe("CANCELLED");
    const addrs = await sql`select id from public.addresses where user_id = ${B}`;
    expect(addrs).toHaveLength(0);
  });

  it("an older attempt paid after the order is PAID is recorded for refund", async () => {
    await choose(firstRef, "success");
    await sql`update public.payments set status = 'pending' where reference = ${firstRef}`;
    const v = { reference: firstRef, status: "success" as const, currency: "GHS", channel: "mobile_money", providerTransactionId: "t2", paidAt: null, raw: {} };
    const [p] = await sql`select amount_minor from public.payments where reference = ${firstRef}`;
    expect((await confirmPayment({ ...v, amountMinor: p!.amount_minor }, { type: "webhook" })).outcome).toBe("duplicate");
    const notes = await sql`select note from public.order_events where order_id = ${orderId} and note like 'Extra payment%'`;
    expect(notes).toHaveLength(1);
  });

  it("enforces the state machine on staff moves", async () => {
    await expect(transitionOrder(orderId, "DELIVERED", { type: "staff" })).rejects.toBeInstanceOf(TransitionError);
    const moved = await transitionOrder(orderId, "ON_HOLD", { type: "staff" }, "Seller slow");
    expect(moved).toMatchObject({ status: "ON_HOLD", previousStatus: "PAID" });
    const back = await transitionOrder(orderId, "PAID", { type: "staff" });
    expect(back).toMatchObject({ status: "PAID", previousStatus: null });
  });

  it("exports the customer's data and refuses deletion while an order is in progress", async () => {
    const data = await exportUserData(A);
    expect(data.orders.map((o) => o.id)).toContain(orderId);
    expect(data.payments.some((p) => p.reference === paidRef)).toBe(true);
    await expect(deleteAccount(A)).rejects.toBeInstanceOf(AccountError);
  });
});
