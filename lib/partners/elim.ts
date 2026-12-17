import { ElimClient, type ElimConfig } from "@/lib/elim/client";
import { arr, int, obj, str, yuanToFen } from "@/lib/catalog/providers/shared";
import { groupByMarketplace, PartnerError, combineStatuses, type PartnerOrderPayload, type PartnerStatus, type PurchasingPartner, type SubmitResult } from "./types";

/** Elim order status → our partner status (elim.asia/en/docs/order). */
export function mapElimStatus(status: string | null, paymentStatus?: string | null): PartnerStatus {
  switch (status) {
    case "creating":
    case "preview_finalization_pending":
      return "purchasing";
    case "pending_payment":
      return paymentStatus === "rejected" ? "problem" : "purchasing";
    case "paid":
    case "shipped":
      return "purchased";
    case "completed":
      return "at_warehouse";
    case "cancelled":
    case "closed":
    case "expired":
    case "cancellation_failed":
    case "route_unknown":
      return "problem";
    default:
      return "pending";
  }
}

const elimPlatform = (p: string) => {
  if (p === "taobao" || p === "tmall") return "taobao";
  if (p === "1688") return "alibaba";
  throw new PartnerError(`Elim can't buy ${p} items. Buy those by hand or split the order.`);
};

/**
 * Elim Order API: previews each marketplace order (price + availability), then creates it with an
 * idempotency key so a retry never buys twice. Payment comes from the FaBraH wallet at Elim:
 * automatically only when ELIM_AUTO_PAY is on AND the previewed goods cost is within the tolerance
 * of what we quoted; otherwise staff approve it in the Elim dashboard.
 */
export class ElimPartner implements PurchasingPartner {
  readonly name = "elim" as const;
  private readonly api: ElimClient;
  constructor(private readonly cfg: ElimConfig & { autoPay: boolean; priceToleranceBps: number }) {
    this.api = new ElimClient(cfg);
  }

  async submitOrder(order: PartnerOrderPayload): Promise<SubmitResult> {
    if (!order.lines.length) throw new PartnerError("The order has no items.");
    const groups = groupByMarketplace(order.lines, elimPlatform);
    const ids: string[] = [];
    const notes: string[] = [];
    for (const [platform, lines] of groups) {
      const missingSku = lines.find((l) => !l.skuId);
      if (missingSku) throw new PartnerError(`"${missingSku.title}" has no option selected, so it can't be bought automatically.`);
      const body = {
        platform,
        receiver_address: {
          name: order.warehouse.name,
          phone: order.warehouse.phone,
          province: order.warehouse.province,
          city: order.warehouse.city,
          district: order.warehouse.district,
          address: `${order.warehouse.address} (${order.orderNumber})`,
          postcode: order.warehouse.postcode,
        },
        line_items: lines.map((l) => ({ product_ref: l.productId, sku_ref: l.skuId, quantity: l.quantity })),
        note: order.orderNumber,
      };
      const preview = obj(await this.api.request("POST", "/v1/orders/preview", body));
      const unavailable = arr(preview.unavailable_items ?? preview.errors).length > 0 || preview.available === false;
      if (unavailable) throw new PartnerError(`Elim says some ${platform === "alibaba" ? "1688" : "Taobao"} items are unavailable. Check stock and options, or buy by hand.`);
      const quotedFen = lines.reduce((s, l) => s + l.unitPriceFen * l.quantity, 0);
      const previewFen = goodsTotalFen(preview);
      const withinPrice = previewFen !== null && previewFen <= Math.ceil((quotedFen * (10_000 + this.cfg.priceToleranceBps)) / 10_000);
      const autoPay = this.cfg.autoPay && withinPrice;
      const created = obj(
        await this.api.request("POST", "/v1/orders", {
          ...body,
          idempotency_key: `${order.orderId}:${platform}`,
          auto_pay: autoPay,
          ...(str(preview.preview_token) ? { preview_token: str(preview.preview_token) } : {}),
        }),
      );
      const id = str(created.id ?? obj(created.order).id);
      if (!id) throw new PartnerError("Elim did not return an order id.");
      ids.push(id);
      if (previewFen !== null && previewFen > quotedFen) notes.push(`${id}: seller price is ¥${(previewFen / 100).toFixed(2)} vs ¥${(quotedFen / 100).toFixed(2)} quoted`);
      if (!autoPay) notes.push(`${id}: approve payment in the Elim dashboard`);
    }
    return { partnerOrderId: ids.join(","), ...(notes.length ? { note: notes.join("; ") } : {}) };
  }

  async getStatus(partnerOrderId: string): Promise<PartnerStatus> {
    const statuses: PartnerStatus[] = [];
    for (const id of partnerOrderId.split(",").filter(Boolean)) {
      const o = obj(await this.api.request("GET", `/v1/orders/${encodeURIComponent(id)}`));
      statuses.push(mapElimStatus(str(o.status), str(o.payment_status)));
    }
    return combineStatuses(statuses);
  }
}

/** Goods subtotal from a preview (without China shipping), in fen; null when Elim didn't say. */
export function goodsTotalFen(preview: Record<string, unknown>): number | null {
  for (const k of ["goods_amount", "total_goods_amount", "items_amount", "subtotal"]) {
    const v = yuanToFen(preview[k]);
    if (v !== null) return v;
  }
  const total = yuanToFen(preview.total_amount ?? preview.total);
  const post = yuanToFen(preview.total_post_fee) ?? 0;
  if (total !== null) return Math.max(0, total - post);
  const lines = arr(preview.line_items).map(obj);
  if (!lines.length) return null;
  let sum = 0;
  for (const l of lines) {
    const price = yuanToFen(l.price ?? l.unit_price);
    const qty = int(l.quantity);
    if (price === null || qty === null) return null;
    sum += price * qty;
  }
  return sum;
}
