/** M7 money flows against a real Postgres: store credit, balance payments, refunds (+ webhooks) and reports. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.PAYSTACK_MODE = "mock";
  process.env.WHATSAPP_MODE = "mock";
  process.env.JOBS_MODE = "inline";
}
const U = "7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a";
const ADMIN = "7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b";

describe.skipIf(!url)("store credit, balance payments, refunds and reports", async () => {
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout, confirmPayment, transitionOrder, CheckoutError } = await import("@/lib/orders/service");
  const { startBalancePayment } = await import("@/lib/orders/balance");
  const { setBalanceDue } = await import("@/lib/admin/orders");
  const { adjustCredit, creditBalance, CreditError } = await import("@/lib/credits/service");
  const { issueRefund, refundablePayments, RefundError } = await import("@/lib/payments/refunds");
  const { getPaymentProvider, MOCK_WEBHOOK_SECRET } = await import("@/lib/payments");
  const { handlePaystackWebhook } = await import("@/lib/payments/webhook");
  const { signPaystack } = await import("@/lib/payments/signature");
  const { deleteAccount, exportUserData } = await import("@/lib/account/service");
  const { marginReport, aiSpendReport, parseRange } = await import("@/lib/admin/reports");

  const users = [U, ADMIN];
  async function cleanup() {
    const orders = (await sql`select id from public.orders where user_id in ${sql(users)}`).map((o) => o.id as string);
    await sql`delete from public.notifications where user_id in ${sql(users)}`;
    await sql`delete from public.credits where user_id in ${sql(users)}`;
    await sql`delete from public.config_audit_log where changed_by in ${sql(users)}`;
    if (orders.length) {
      await sql`delete from public.webhook_events where event_id like 'refund.%' and payload->'data'->>'transaction_reference' in (select reference from public.payments where order_id in ${sql(orders)})`;
      await sql`delete from public.refunds where order_id in ${sql(orders)}`;
      await sql`delete from public.purchases where order_id in ${sql(orders)}`;
      await sql`delete from public.payments where order_id in ${sql(orders)}`;
      await sql`delete from public.orders where id in ${sql(orders)}`;
    }
    await sql`delete from public.quotes where user_id in ${sql(users)}`;
    await sql`delete from public.ai_usage where feature = 'test_report'`;
    await sql`delete from auth.users where id in ${sql(users)}`;
  }

  async function newOrder(useCredit = false) {
    const { quoteId } = await createQuote({ userId: U, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: 5 }] });
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    return startCheckout(U, quoteId, { method: "pickup", pickupLocationId: pickup!.id }, { useCredit });
  }
  const pay = (p: { reference: string; amountMinor: number }) =>
    confirmPayment({ reference: p.reference, status: "success", amountMinor: p.amountMinor, currency: "GHS", channel: "mobile_money", providerTransactionId: `trx_${p.reference}`, paidAt: null, raw: {} }, { type: "webhook" });
  const order = async (id: string) => (await sql`select status, balance_due_minor, total_minor, previous_status from public.orders where id = ${id}`)[0]!;
  const refunds = (id: string) => sql`select amount_minor, status, provider_refund_id, raw from public.refunds where order_id = ${id} order by created_at`;
  const templates = async (id: string) => (await sql`select template, body from public.notifications where order_id = ${id} order by created_at`).map((n) => n as { template: string; body: string });
  const refundWebhook = (event: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ event, data });
    return handlePaystackWebhook(body, signPaystack(body, MOCK_WEBHOOK_SECRET));
  };

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${U}, '233241770001'), (${ADMIN}, '233241770002')`;
    await sql`update public.users set role = 'admin' where id = ${ADMIN}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  describe("store credit", () => {
    it("lets admins add credit but never take the balance below zero", async () => {
      await adjustCredit(U, 5000, "goodwill: late delivery", ADMIN);
      expect(await creditBalance(U)).toBe(5000);
      await expect(adjustCredit(U, -6000, "correction", ADMIN)).rejects.toBeInstanceOf(CreditError);
      await expect(adjustCredit(U, 100, "  ", ADMIN)).rejects.toThrow(/reason/);
      const [audit] = await sql`select new_value from public.config_audit_log where table_name = 'credits' and record_key = ${U}`;
      expect(audit!.new_value).toMatchObject({ balanceMinor: 5000 });
      // Credit is money owed: the account can't be deleted until it's refunded, and it's in the export.
      await expect(deleteAccount(U)).rejects.toThrow(/store credit/);
      expect((await exportUserData(U)).storeCredit).toEqual([expect.objectContaining({ amountMinor: 5000 })]);
    });

    it("uses part of an order total from credit and takes it when the payment is confirmed", async () => {
      const r = await newOrder(true);
      expect(r.creditAppliedMinor).toBe(5000);
      const o = await order(r.orderId);
      expect(r.payment!.amountMinor).toBe(o.total_minor - 5000);
      // Reserved, not yet spent.
      expect(await creditBalance(U)).toBe(5000);
      await pay(r.payment!);
      expect(await creditBalance(U)).toBe(0);
      expect(await order(r.orderId)).toMatchObject({ status: "PAID", balance_due_minor: 0 });
    });

    it("turns credit that was spent elsewhere meanwhile into balance due, not free goods", async () => {
      await adjustCredit(U, 3000, "goodwill", ADMIN);
      const a = await newOrder(true);
      const b = await newOrder(true);
      expect(a.creditAppliedMinor).toBe(3000);
      expect(b.creditAppliedMinor).toBe(3000);
      await pay(a.payment!);
      await pay(b.payment!);
      expect(await creditBalance(U)).toBe(0);
      expect((await order(a.orderId)).balance_due_minor).toBe(0);
      expect((await order(b.orderId)).balance_due_minor).toBe(3000);
      // Only credit actually used counts as refundable credit.
      const [info] = await refundablePayments(b.orderId);
      expect(info!.maxMinor).toBe(info!.payment.amountMinor);
    });

    it("pays an order entirely from credit without Paystack", async () => {
      const probe = await newOrder(false);
      const total = (await order(probe.orderId)).total_minor;
      await adjustCredit(U, total + 1000, "big goodwill", ADMIN);
      const r = await newOrder(true);
      expect(r.payment).toBeUndefined();
      expect(r.creditAppliedMinor).toBe(total);
      expect(await order(r.orderId)).toMatchObject({ status: "PAID", balance_due_minor: 0 });
      expect(await creditBalance(U)).toBe(1000);
      const [p] = await sql`select channel, status, amount_minor from public.payments where order_id = ${r.orderId}`;
      expect(p).toMatchObject({ channel: "credit", status: "success", amount_minor: total });
      await adjustCredit(U, -1000, "reset", ADMIN);
    });
  });

  describe("balance payments", () => {
    let orderId = "";
    it("opens a Paystack payment for the balance and clears it once paid", async () => {
      const r = await newOrder();
      orderId = r.orderId;
      await expect(startBalancePayment(U, orderId)).rejects.toBeInstanceOf(CheckoutError);
      await pay(r.payment!);
      await setBalanceDue(orderId, 2500, "extra freight", ADMIN);
      await expect(startBalancePayment(ADMIN, orderId)).rejects.toThrow(/couldn't find/);
      const bal = await startBalancePayment(U, orderId);
      expect(bal.amountMinor).toBe(2500);
      expect((await pay(bal)).outcome).toBe("paid");
      expect(await order(orderId)).toMatchObject({ status: "PAID", balance_due_minor: 0 });
      // Repeated confirmation is a no-op.
      expect((await pay(bal)).outcome).toBe("already");
    });
  });

  describe("refunds", () => {
    it("refunds part of an order to MoMo and resumes it where it was", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      await transitionOrder(r.orderId, "PURCHASING", { type: "staff" });
      const [info] = await refundablePayments(r.orderId);
      const res = await issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: 1500, reason: "one colour out of stock", outcome: "partial", method: "original" }, ADMIN);
      expect(res.status).toBe("processed");
      expect(await order(r.orderId)).toMatchObject({ status: "PURCHASING" });
      const statuses = (await sql`select to_status from public.order_events where order_id = ${r.orderId} order by created_at`).map((e) => e.to_status);
      expect(statuses.slice(-3)).toEqual(["REFUND_PENDING", "PARTIALLY_REFUNDED", "PURCHASING"]);
      const [ref] = await refunds(r.orderId);
      expect(ref).toMatchObject({ amount_minor: 1500, status: "processed" });
      expect(ref!.provider_refund_id).toMatch(/^mock_refund_/);
      const note = (await templates(r.orderId)).find((n) => n.template === "refund_issued");
      expect(note?.body).toContain("15.00");
    });

    it("refuses refunds above what is left on the payment", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      const [info] = await refundablePayments(r.orderId);
      const base = { orderId: r.orderId, paymentId: info!.payment.id, reason: "test", outcome: "none" as const, method: "original" as const };
      await expect(issueRefund({ ...base, amountMinor: info!.maxMinor + 1 }, ADMIN)).rejects.toBeInstanceOf(RefundError);
      await expect(issueRefund({ ...base, amountMinor: 0 }, ADMIN)).rejects.toThrow(/above zero/);
      await expect(issueRefund({ ...base, amountMinor: 100, reason: " " }, ADMIN)).rejects.toThrow(/reason/);
      await issueRefund({ ...base, amountMinor: info!.maxMinor - 100 }, ADMIN);
      await expect(issueRefund({ ...base, amountMinor: 101 }, ADMIN)).rejects.toThrow(/1\.00 is left|GH₵1\.00/);
      // A money-only refund doesn't change the status.
      expect((await order(r.orderId)).status).toBe("PAID");
    });

    it("cancels an order with a refund to store credit", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      const [info] = await refundablePayments(r.orderId);
      const before = await creditBalance(U);
      await issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: info!.maxMinor, reason: "customer cancelled", outcome: "cancel", method: "credit" }, ADMIN);
      expect(await creditBalance(U)).toBe(before + info!.maxMinor);
      expect(await order(r.orderId)).toMatchObject({ status: "REFUNDED", balance_due_minor: 0 });
      const note = (await templates(r.orderId)).find((n) => n.template === "refund_issued");
      expect(note?.body).toMatch(/credit/i);
      await adjustCredit(U, -info!.maxMinor, "reset", ADMIN);
    });

    it("waits for Paystack's webhook when the refund is pending, once per event", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      const [info] = await refundablePayments(r.orderId);
      const spy = vi.spyOn(getPaymentProvider(), "refund").mockResolvedValueOnce({ providerRefundId: "rf_1", status: "pending" });
      const res = await issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: info!.maxMinor, reason: "seller out of stock", outcome: "cancel", method: "original" }, ADMIN);
      spy.mockRestore();
      expect(res.status).toBe("pending");
      expect((await order(r.orderId)).status).toBe("REFUND_PENDING");
      expect(await templates(r.orderId)).not.toContainEqual(expect.objectContaining({ template: "refund_issued" }));

      // A webhook for another amount doesn't match.
      const other = await refundWebhook("refund.processed", { transaction_reference: r.payment!.reference, amount: 1, refund_reference: "x" });
      expect(other.body.result).toBe("no-pending-refund");
      const data = { transaction_reference: r.payment!.reference, amount: String(info!.maxMinor), refund_reference: "rf_ref_1", status: "processed" };
      expect((await refundWebhook("refund.processed", data)).body.result).toBe("refund-processed");
      expect((await refundWebhook("refund.processed", data)).body.result).toBe("duplicate");
      expect(await order(r.orderId)).toMatchObject({ status: "REFUNDED" });
      expect((await refunds(r.orderId))[0]!.status).toBe("processed");
      expect((await templates(r.orderId)).filter((n) => n.template === "refund_issued")).toHaveLength(1);
    });

    it("keeps the order in Refund pending when Paystack refuses the refund", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      const [info] = await refundablePayments(r.orderId);
      const spy = vi.spyOn(getPaymentProvider(), "refund").mockRejectedValueOnce(new Error("Transaction has been fully reversed"));
      await expect(issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: 1000, reason: "test", outcome: "partial", method: "original" }, ADMIN)).rejects.toThrow(/Paystack refused/);
      spy.mockRestore();
      expect((await order(r.orderId)).status).toBe("REFUND_PENDING");
      expect((await refunds(r.orderId))[0]!.status).toBe("failed");
      // A failed refund doesn't use up the refundable amount.
      expect((await refundablePayments(r.orderId))[0]!.maxMinor).toBe(info!.maxMinor);
    });

    it("refunds credit used with a card payment only as credit", async () => {
      await adjustCredit(U, 2000, "goodwill", ADMIN);
      const r = await newOrder(true);
      await pay(r.payment!);
      const [info] = await refundablePayments(r.orderId);
      expect(info!.maxMinor).toBe(info!.maxToOriginalMinor + 2000);
      await expect(
        issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: info!.maxToOriginalMinor + 1, reason: "test", outcome: "none", method: "original" }, ADMIN),
      ).rejects.toThrow(/as credit/);
      await issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: info!.maxMinor, reason: "all back", outcome: "none", method: "credit" }, ADMIN);
      expect(await creditBalance(U)).toBe(info!.maxMinor);
      await adjustCredit(U, -info!.maxMinor, "reset", ADMIN);
    });
  });

  describe("reports", () => {
    it("computes margin per paid order from payments, refunds and actual purchase cost", async () => {
      const r = await newOrder();
      await pay(r.payment!);
      const range = parseRange(undefined, undefined);
      const before = (await marginReport(range)).find((m) => m.orderId === r.orderId)!;
      expect(before.paidMinor).toBe(r.payment!.amountMinor);
      expect(before.actualGoodsMinor).toBeNull();
      expect(before.marginMinor).toBe(before.paidMinor - before.quotedGoodsMinor - before.otherCostsMinor);

      await sql`insert into public.purchases (order_id, actual_cost_minor, currency, purchased_by) values (${r.orderId}, 1000, 'CNY', ${ADMIN})`;
      const [info] = await refundablePayments(r.orderId);
      await issueRefund({ orderId: r.orderId, paymentId: info!.payment.id, amountMinor: 500, reason: "goodwill", outcome: "none", method: "original" }, ADMIN);
      const after = (await marginReport(range)).find((m) => m.orderId === r.orderId)!;
      expect(after.refundedMinor).toBe(500);
      expect(after.actualGoodsMinor).toBeGreaterThan(0);
      expect(after.marginMinor).toBe(after.paidMinor - 500 - after.actualGoodsMinor! - after.otherCostsMinor);
      // Orders outside the range are left out.
      expect(await marginReport(parseRange("2020-01-01", "2020-01-31"))).toEqual([]);
    });

    it("sums AI spend per day, feature and model", async () => {
      await sql`insert into public.ai_usage (feature, model, tokens_in, tokens_out, cost_usd_micro, success) values
        ('test_report', 'm1', 100, 50, 1500, true), ('test_report', 'm1', 10, 0, 0, false), ('test_report', 'm2', 1, 1, 2, true)`;
      const rows = (await aiSpendReport(parseRange())).filter((r) => r.feature === "test_report");
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.model === "m1")).toMatchObject({ calls: 2, failures: 1, tokensIn: 110, tokensOut: 50, costUsd: 0.0015 });
    });
  });
});
