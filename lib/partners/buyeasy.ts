import { obj, str } from "@/lib/catalog/providers/shared";
import { groupByMarketplace, PartnerError, type PartnerOrderPayload, type PartnerStatus, type PurchasingPartner, type SubmitResult } from "./types";

export interface BuyEasyConfig {
  baseUrl: string;
  appKey: string;
  token: string;
  fetchImpl?: typeof fetch;
}

/** Create-order endpoints per marketplace (BuyEasy OPEN API, gl4sfvvtac.apifox.cn). */
const CREATE_PATH = {
  alibaba: "/openapi/order/alibaba_create_order",
  // Taobao path follows BuyEasy's naming (taobao_confirm_order is documented); confirm with BuyEasy before going live.
  taobao: "/openapi/order/taobao_create_order",
} as const;

const marketplace = (p: string): keyof typeof CREATE_PATH => {
  if (p === "1688") return "alibaba";
  if (p === "taobao" || p === "tmall") return "taobao";
  throw new PartnerError(`BuyEasy can't buy ${p} items. Buy those by hand or split the order.`);
};

/**
 * BuyEasy OPEN API: Taobao/Tmall and 1688 ordering for cross-border businesses. Auth is a Bearer token
 * plus the app_key query parameter; bodies are multipart form fields holding JSON. BuyEasy publishes
 * no status webhook, so progress is read from their dashboard and staff update FaBraH by hand.
 */
export class BuyEasyPartner implements PurchasingPartner {
  readonly name = "buyeasy" as const;
  constructor(private readonly cfg: BuyEasyConfig) {}

  private async post(path: string, fields: Record<string, string>): Promise<Record<string, unknown>> {
    const url = new URL(path, this.cfg.baseUrl);
    url.searchParams.set("app_key", this.cfg.appKey);
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await (this.cfg.fetchImpl ?? fetch)(url, { method: "POST", headers: { Authorization: `Bearer ${this.cfg.token}` }, body: form, signal: AbortSignal.timeout(20_000) });
    const json = obj(await res.json().catch(() => null));
    const code = str(json.code);
    if (!res.ok || (code !== null && code !== "0" && code !== "200")) throw new PartnerError(`BuyEasy ${path} failed (${res.status}): ${str(json.msg) ?? str(obj(json.result).error_msg) ?? "unknown error"}`.slice(0, 500));
    return json;
  }

  async submitOrder(order: PartnerOrderPayload): Promise<SubmitResult> {
    if (!order.lines.length) throw new PartnerError("The order has no items.");
    const w = order.warehouse;
    const address = JSON.stringify({ fullName: w.name, mobile: w.phone, phone: w.phone, postCode: w.postcode, provinceText: w.province, cityText: w.city, areaText: w.district, townText: "", address: `${w.address} (${order.orderNumber})` });
    const ids: string[] = [];
    for (const [m, lines] of groupByMarketplace(order.lines, marketplace)) {
      const missingSku = lines.find((l) => !l.skuId);
      if (missingSku) throw new PartnerError(`"${missingSku.title}" has no option selected, so it can't be bought automatically.`);
      const cart = JSON.stringify(lines.map((l) => (m === "alibaba" ? { offerId: l.productId, specId: l.skuId, quantity: l.quantity } : { itemId: l.productId, skuId: l.skuId, quantity: l.quantity })));
      const json = await this.post(CREATE_PATH[m], { address_param: address, cart_param: cart, outside_order_id: `${order.orderNumber}-${m}`, message: order.orderNumber });
      const data = obj(json.data);
      if (data.success === false || data.success === "false") throw new PartnerError(`BuyEasy could not create the ${m === "alibaba" ? "1688" : "Taobao"} order.`);
      const id = str(data.orderId ?? obj((data.orderList as unknown[] | undefined)?.[0]).orderId);
      if (!id) throw new PartnerError("BuyEasy did not return an order id.");
      ids.push(id);
    }
    return { partnerOrderId: ids.join(","), note: "Pay and track these orders in the BuyEasy dashboard, then update FaBraH." };
  }

  async getStatus(): Promise<PartnerStatus> {
    return "purchasing";
  }
}
