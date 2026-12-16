/** Admin panel services against a real, seeded Postgres: queue, purchases, QC photos, batches, config. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const storageDir = await mkdtemp(path.join(tmpdir(), "fabra-admin-"));
if (url) {
  process.env.DATABASE_URL = url;
  process.env.PAYSTACK_MODE = "mock";
  process.env.STORAGE_MODE = "mock";
  process.env.STORAGE_MOCK_DIR = storageDir;
}
const CUSTOMER = "55555555-5555-4555-8555-555555555555";
const STAFF = "66666666-6666-4666-8666-666666666666";
const ADMIN = "77777777-7777-4777-8777-777777777777";

describe.skipIf(!url)("admin panel services", async () => {
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout, confirmPayment } = await import("@/lib/orders/service");
  const admin = await import("@/lib/admin/orders");
  const batches = await import("@/lib/admin/shipments");
  const config = await import("@/lib/admin/config");
  const { stuckOrders, dashboardStats } = await import("@/lib/admin/dashboard");
  const { getCurrentRates } = await import("@/lib/fx/service");
  const { loadPricingConfig } = await import("@/lib/config/pricing");

  const ids = [CUSTOMER, STAFF, ADMIN];
  async function cleanup() {
    const orders = (await sql`select id from public.orders where user_id = ${CUSTOMER}`).map((o) => o.id as string);
    if (orders.length) {
      await sql`delete from public.shipment_items where order_id in ${sql(orders)}`;
      await sql`delete from public.purchases where order_id in ${sql(orders)}`;
      await sql`delete from public.notifications where order_id in ${sql(orders)}`;
      await sql`delete from public.payments where order_id in ${sql(orders)}`;
      await sql`delete from public.orders where id in ${sql(orders)}`;
    }
    await sql`delete from public.shipments where batch_code like 'A%' and not exists (select 1 from public.shipment_items si where si.shipment_id = shipments.id)`;
    await sql`delete from public.config_audit_log where changed_by in ${sql(ids)}`;
    await sql`update public.pricing_config set updated_by = null where updated_by in ${sql(ids)}`;
    await sql`delete from public.fx_rates where set_by in ${sql(ids)}`;
    await sql`delete from public.quotes where user_id = ${CUSTOMER}`;
    await sql`delete from auth.users where id in ${sql(ids)}`;
  }

  async function paidOrder(qty = 10) {
    const { quoteId } = await createQuote({ userId: CUSTOMER, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: qty }] });
    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const r = await startCheckout(CUSTOMER, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    await confirmPayment({ reference: r.payment!.reference, status: "success", amountMinor: r.payment!.amountMinor, currency: "GHS", channel: "mobile_money", providerTransactionId: "t", paidAt: null, raw: {} }, { type: "webhook" });
    return r.orderId;
  }

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${CUSTOMER}, '233241220001'), (${STAFF}, '233241220002'), (${ADMIN}, '233241220003')`;
    await sql`update public.users set role = 'staff' where id = ${STAFF}`;
    await sql`update public.users set role = 'admin' where id = ${ADMIN}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
    await rm(storageDir, { recursive: true, force: true });
  });

  let orderId = "";
  let itemId = "";

  it("lists paid orders in the queue and filters them", async () => {
    orderId = await paidOrder();
    const [o] = await sql`select number from public.orders where id = ${orderId}`;
    const byNumber = await admin.listAdminOrders({ q: `FB-${o!.number}` });
    expect(byNumber.rows.map((r) => r.id)).toEqual([orderId]);
    expect(byNumber.rows[0]!.itemCount).toBe(1);
    const byPhone = await admin.listAdminOrders({ q: "0241220001", status: "PAID" });
    expect(byPhone.rows.map((r) => r.id)).toContain(orderId);
    expect((await admin.listAdminOrders({ status: "DELIVERED", q: `${o!.number}` })).rows).toHaveLength(0);
    expect((await admin.statusCounts()).PAID).toBeGreaterThan(0);
  });

  it("bulk moves orders and reports the ones the state machine refuses", async () => {
    const res = await admin.bulkTransition([orderId], "PURCHASING", STAFF, "Buying today");
    expect(res).toEqual([{ orderId, ok: true }]);
    const bad = await admin.bulkTransition([orderId], "DELIVERED", STAFF);
    expect(bad[0]).toMatchObject({ ok: false });
    expect(bad[0]!.error).toMatch(/PURCHASING to DELIVERED/);
  });

  it("records purchases, item statuses, notes and QC photos", async () => {
    const detail = await admin.getAdminOrder(orderId);
    itemId = detail!.items[0]!.id;
    await admin.recordPurchase(itemId, 17_500, "1688-998877", STAFF);
    await expect(admin.recordPurchase(itemId, 0, null, STAFF)).rejects.toThrow(/amount/);
    await admin.setItemStatus(itemId, "purchased", STAFF, "Seller shipped");
    await admin.addOrderNote(orderId, STAFF, "Customer asked for extra bubble wrap");
    await expect(admin.addOrderNote(orderId, STAFF, "  ")).rejects.toThrow();
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#123456" } }).png().toBuffer();
    await admin.addQcPhoto(orderId, itemId, png, STAFF);
    await expect(admin.addQcPhoto(orderId, "00000000-0000-4000-8000-000000000000", png, STAFF)).rejects.toThrow(/not found/);

    const after = await admin.getAdminOrder(orderId);
    expect(after!.items[0]!.status).toBe("purchased");
    expect(after!.items[0]!.purchases[0]).toMatchObject({ actualCostMinor: 17_500, sellerOrderNo: "1688-998877" });
    expect(after!.photos).toHaveLength(1);
    expect(after!.photos[0]!.url).toMatch(/^\/api\/dev\/files\/qc-photos\/orders\//);
    expect(after!.events.map((e) => e.note)).toEqual(expect.arrayContaining(["Customer asked for extra bubble wrap", "Item marked purchased: Seller shipped"]));
  });

  it("sets and clears a manual balance", async () => {
    await admin.setBalanceDue(orderId, 4_500, "Seller raised the price", STAFF);
    expect((await sql`select balance_due_minor from public.orders where id = ${orderId}`)[0]!.balance_due_minor).toBe(4_500);
    await expect(admin.setBalanceDue(orderId, 100, "", STAFF)).rejects.toThrow(/why/);
    await admin.setBalanceDue(orderId, 0, "Seller honoured the price", STAFF);
  });

  it("batches: add, weigh (balance raised idempotently), remove, ship, arrive", async () => {
    await admin.bulkTransition([orderId], "PURCHASED", STAFF);
    await admin.bulkTransition([orderId], "AT_CHINA_WAREHOUSE", STAFF);
    await admin.bulkTransition([orderId], "QC_DONE", STAFF);

    const sea = await batches.createBatch("sea", null);
    await expect(batches.addOrderToBatch(sea.id, orderId, STAFF)).rejects.toThrow(/ships by air/);
    const air = await batches.createBatch("air", "Test Forwarder");
    expect(air.batchCode).toMatch(/^A\d{6}-[0-9A-F]{4}$/);
    expect((await batches.getBatch(air.id))!.ready.map((r) => r.id)).toContain(orderId);
    await batches.addOrderToBatch(air.id, orderId, STAFF);
    await expect(batches.markBatchShipped(air.id, null, null, STAFF)).rejects.toThrow(/Weigh every order/);

    const [{ value: quotedKg }] = (await sql`select (pricing_snapshot->'chargeable'->>'value')::float as value from public.quotes q join public.orders o on o.quote_id = q.id where o.id = ${orderId}`) as unknown as [{ value: number }];
    const item = (await batches.getBatch(air.id))!.items[0]!.item;
    const light = await batches.recordMeasurement(item.id, quotedKg, null, STAFF);
    expect(light.balanceMinor).toBe(0);
    const heavy = await batches.recordMeasurement(item.id, quotedKg * 2, null, STAFF);
    expect(heavy.balanceMinor).toBeGreaterThan(0);
    await batches.recordMeasurement(item.id, quotedKg * 2, null, STAFF); // same again: no double charge
    const bal = async () => (await sql`select balance_due_minor from public.orders where id = ${orderId}`)[0]!.balance_due_minor as number;
    expect(await bal()).toBe(heavy.balanceMinor);

    await batches.removeOrderFromBatch(air.id, orderId, STAFF);
    expect(await bal()).toBe(0);
    expect((await sql`select status from public.orders where id = ${orderId}`)[0]!.status).toBe("QC_DONE");

    await batches.addOrderToBatch(air.id, orderId, STAFF);
    const again = (await batches.getBatch(air.id))!.items[0]!.item;
    await batches.recordMeasurement(again.id, quotedKg * 1.05, null, STAFF);
    await batches.markBatchShipped(air.id, null, "AWB-123", STAFF);
    expect((await sql`select status from public.orders where id = ${orderId}`)[0]!.status).toBe("SHIPPED");
    await expect(batches.recordMeasurement(again.id, 1, null, STAFF)).rejects.toThrow(/already shipped/);
    await batches.markBatchArrived(air.id, STAFF);
    expect((await sql`select status from public.orders where id = ${orderId}`)[0]!.status).toBe("ARRIVED_GHANA");
    const [s] = await sql`select status, tracking, carrier from public.shipments where id = ${air.id}`;
    expect(s).toMatchObject({ status: "arrived", tracking: "AWB-123", carrier: "Test Forwarder" });
    await sql`delete from public.shipments where id = ${sea.id}`;
  });

  it("edits pricing config with validation and an audit trail", async () => {
    const before = await loadPricingConfig();
    await expect(config.updatePricingConfig("service_fee_bps", "-5", STAFF)).rejects.toThrow(/service_fee_bps/);
    await expect(config.updatePricingConfig("service_fee_bps", "not json", STAFF)).rejects.toThrow(/JSON/);
    await expect(config.updatePricingConfig("nope", "1", STAFF)).rejects.toThrow(/Unknown/);
    await config.updatePricingConfig("service_fee_bps", "850", STAFF);
    expect((await loadPricingConfig()).service_fee_bps).toBe(850);
    const [row] = await sql`select is_placeholder from public.pricing_config where key = 'service_fee_bps'`;
    expect(row!.is_placeholder).toBe(false);
    const audit = await config.listAudit(10);
    expect(audit.find((a) => a.log.recordKey === "service_fee_bps")!.log).toMatchObject({ oldValue: before.service_fee_bps, newValue: 850 });
    await config.updatePricingConfig("service_fee_bps", String(before.service_fee_bps), STAFF);
    await sql`update public.pricing_config set is_placeholder = true where key = 'service_fee_bps'`;
  });

  it("manual FX overrides are used by new quotes at once", async () => {
    await expect(config.setFxOverride("CNY_GHS", "abc", STAFF)).rejects.toThrow(/number/);
    await config.setFxOverride("CNY_GHS", "2.1234", STAFF);
    expect((await getCurrentRates()).CNY_GHS).toBe("2.1234000000");
    await sql`delete from public.fx_rates where set_by = ${STAFF}`;
  });

  it("prohibited items and pickup points can be added and edited", async () => {
    await config.saveProhibited(null, { name: "Test drones", rule: "restricted", keywords: ["test-drone-xyz"], message: "Drones need a permit.", active: true }, STAFF);
    const rule = (await config.listProhibited()).find((r) => r.name === "Test drones")!;
    await config.saveProhibited(rule.id, { ...rule, keywords: ["test-drone-xyz", "quadcopter-xyz"], active: false }, STAFF);
    expect((await config.listProhibited()).find((r) => r.id === rule.id)).toMatchObject({ active: false, keywords: ["test-drone-xyz", "quadcopter-xyz"] });
    await sql`delete from public.prohibited_items where id = ${rule.id}`;

    await config.savePickup(null, { name: "Test Point", region: "Volta", city: "Ho", address: "Main street 1", gpsCode: null, phone: null, hours: null, active: false }, STAFF);
    const p = (await config.listPickups()).find((x) => x.name === "Test Point")!;
    await config.savePickup(p.id, { ...p, hours: "Mon–Fri 9–5" }, STAFF);
    expect((await config.listPickups()).find((x) => x.id === p.id)!.hours).toBe("Mon–Fri 9–5");
    await sql`delete from public.pickup_locations where id = ${p.id}`;
  });

  it("only admins change roles, never their own", async () => {
    await expect(config.setUserRole(CUSTOMER, "staff", { id: STAFF, role: "staff" })).rejects.toThrow(/Only admins/);
    await expect(config.setUserRole(ADMIN, "customer", { id: ADMIN, role: "admin" })).rejects.toThrow(/own role/);
    await config.setUserRole(CUSTOMER, "staff", { id: ADMIN, role: "admin" });
    expect((await sql`select role from public.users where id = ${CUSTOMER}`)[0]!.role).toBe("staff");
    await config.setUserRole(CUSTOMER, "customer", { id: ADMIN, role: "admin" });
  });

  it("dashboard counts today's orders and flags stuck ones", async () => {
    const stuckId = await paidOrder(12);
    await sql`update public.order_events set created_at = now() - interval '3 days' where order_id = ${stuckId} and to_status = 'PAID'`;
    const stuck = await stuckOrders();
    expect(stuck.find((s) => s.id === stuckId)).toMatchObject({ status: "PAID" });
    expect(stuck.find((s) => s.id === orderId)).toBeUndefined();
    const stats = await dashboardStats();
    expect(stats.ordersToday).toBeGreaterThanOrEqual(2);
    expect(stats.revenueTodayMinor).toBeGreaterThan(0);
  });
});
