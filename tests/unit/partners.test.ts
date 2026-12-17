import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { BuyEasyPartner } from "@/lib/partners/buyeasy";
import { ElimPartner, goodsTotalFen, mapElimStatus } from "@/lib/partners/elim";
import { combineStatuses, PartnerError, type PartnerOrderPayload } from "@/lib/partners/types";
import { server } from "../msw/server";

const ELIM = "https://elim.test/api";
const BE = "https://buyeasy.test";
const warehouse = { name: "FaBraH c/o Forwarder", phone: "13800000000", province: "广东省", city: "广州市", district: "白云区", address: "1 Test Rd", postcode: "510000" };
const order = (lines: PartnerOrderPayload["lines"]): PartnerOrderPayload => ({ orderId: "o-1", orderNumber: "FB-100001", shippingMethod: "air", warehouse, lines });
const bag = { platform: "1688", productId: "624596478123", skuId: "111", quantity: 2, title: "Bag", unitPriceFen: 3500 };
const tee = { platform: "tmall", productId: "681234567890", skuId: "5001", quantity: 1, title: "Tee", unitPriceFen: 3150 };

describe("Elim partner", () => {
  function elimServer(previewGoods: string, created: Array<Record<string, unknown>>) {
    let n = 0;
    server.use(
      http.post(`${ELIM}/v1/orders/preview`, () => HttpResponse.json({ data: { goods_amount: previewGoods, total_post_fee: "8.00", preview_token: "pt" } })),
      http.post(`${ELIM}/v1/orders`, async ({ request }) => {
        created.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ data: { id: `ORD${++n}`, status: "creating" } });
      }),
    );
  }

  it("creates one order per marketplace with idempotency keys, shipping to the China warehouse", async () => {
    const created: Array<Record<string, unknown>> = [];
    elimServer("70.00", created);
    const p = new ElimPartner({ baseUrl: ELIM, apiKey: "k", autoPay: false, priceToleranceBps: 500 });
    const res = await p.submitOrder(order([bag, tee]));
    expect(res.partnerOrderId).toBe("ORD1,ORD2");
    expect(res.note).toMatch(/approve payment in the Elim dashboard/);
    expect(created.map((c) => [c.platform, c.idempotency_key, c.auto_pay, c.preview_token])).toEqual([
      ["alibaba", "o-1:alibaba", false, "pt"],
      ["taobao", "o-1:taobao", false, "pt"],
    ]);
    expect(created[0]!.line_items).toEqual([{ product_ref: "624596478123", sku_ref: "111", quantity: 2 }]);
    expect((created[0]!.receiver_address as { address: string }).address).toBe("1 Test Rd (FB-100001)");
  });

  it("auto-pays only when the seller's price is within tolerance of the quote", async () => {
    const ok: Array<Record<string, unknown>> = [];
    elimServer("73.50", ok); // 5% above 70.00
    await new ElimPartner({ baseUrl: ELIM, apiKey: "k", autoPay: true, priceToleranceBps: 500 }).submitOrder(order([bag]));
    expect(ok[0]!.auto_pay).toBe(true);

    const high: Array<Record<string, unknown>> = [];
    elimServer("73.51", high);
    const res = await new ElimPartner({ baseUrl: ELIM, apiKey: "k", autoPay: true, priceToleranceBps: 500 }).submitOrder(order([bag]));
    expect(high[0]!.auto_pay).toBe(false);
    expect(res.note).toMatch(/seller price is ¥73.51 vs ¥70.00 quoted/);
  });

  it("refuses lines it can't buy automatically", async () => {
    const p = new ElimPartner({ baseUrl: ELIM, apiKey: "k", autoPay: false, priceToleranceBps: 500 });
    await expect(p.submitOrder(order([{ ...bag, platform: "pinduoduo" }]))).rejects.toBeInstanceOf(PartnerError);
    await expect(p.submitOrder(order([{ ...bag, skuId: null }]))).rejects.toThrow(/no option selected/);
    server.use(http.post(`${ELIM}/v1/orders/preview`, () => HttpResponse.json({ available: false })));
    await expect(p.submitOrder(order([bag]))).rejects.toThrow(/unavailable/);
  });

  it("maps statuses and combines several marketplace orders", async () => {
    expect(mapElimStatus("paid")).toBe("purchased");
    expect(mapElimStatus("completed")).toBe("at_warehouse");
    expect(mapElimStatus("pending_payment", "rejected")).toBe("problem");
    expect(mapElimStatus("closed")).toBe("problem");
    expect(mapElimStatus("whatever")).toBe("pending");
    expect(combineStatuses(["at_warehouse", "purchased"])).toBe("purchased");
    expect(combineStatuses(["purchased", "problem"])).toBe("problem");
    server.use(http.get(`${ELIM}/v1/orders/:id`, ({ params }) => HttpResponse.json({ data: { id: params.id, status: params.id === "A" ? "paid" : "completed" } })));
    expect(await new ElimPartner({ baseUrl: ELIM, apiKey: "k", autoPay: false, priceToleranceBps: 0 }).getStatus("A,B")).toBe("purchased");
  });

  it("reads the goods total from different preview shapes", () => {
    expect(goodsTotalFen({ total_amount: "78.00", total_post_fee: "8.00" })).toBe(7000);
    expect(goodsTotalFen({ line_items: [{ price: "35", quantity: 2 }] })).toBe(7000);
    expect(goodsTotalFen({})).toBeNull();
  });
});

describe("BuyEasy partner", () => {
  it("creates 1688 and Taobao orders with app_key and bearer token", async () => {
    const calls: Array<{ path: string; appKey: string | null; auth: string | null; cart: unknown; outside: string }> = [];
    server.use(
      http.post(`${BE}/openapi/order/:name`, async ({ request, params }) => {
        const form = await request.formData();
        calls.push({ path: String(params.name), appKey: new URL(request.url).searchParams.get("app_key"), auth: request.headers.get("authorization"), cart: JSON.parse(String(form.get("cart_param"))), outside: String(form.get("outside_order_id")) });
        return HttpResponse.json({ code: "0", msg: "ok", data: { success: true, orderId: params.name === "alibaba_create_order" ? "1688-9" : "TB-7" } });
      }),
    );
    const p = new BuyEasyPartner({ baseUrl: BE, appKey: "44223", token: "tok" });
    const res = await p.submitOrder(order([bag, tee]));
    expect(res.partnerOrderId).toBe("1688-9,TB-7");
    expect(calls).toEqual([
      { path: "alibaba_create_order", appKey: "44223", auth: "Bearer tok", cart: [{ offerId: "624596478123", specId: "111", quantity: 2 }], outside: "FB-100001-alibaba" },
      { path: "taobao_create_order", appKey: "44223", auth: "Bearer tok", cart: [{ itemId: "681234567890", skuId: "5001", quantity: 1 }], outside: "FB-100001-taobao" },
    ]);
  });

  it("surfaces BuyEasy errors", async () => {
    server.use(http.post(`${BE}/openapi/order/:name`, () => HttpResponse.json({ code: "500", msg: "insufficient balance" })));
    await expect(new BuyEasyPartner({ baseUrl: BE, appKey: "1", token: "t" }).submitOrder(order([bag]))).rejects.toThrow(/insufficient balance/);
  });
});
