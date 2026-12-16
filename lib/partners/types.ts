export interface PartnerOrderLine {
  platform: string;
  productId: string;
  skuId: string | null;
  quantity: number;
  title: string;
  sourceUrl?: string;
}

export interface PartnerOrderPayload {
  orderId: string;
  orderNumber: string;
  shippingMethod: "air" | "sea";
  lines: PartnerOrderLine[];
}

export type PartnerStatus = "pending" | "purchasing" | "purchased" | "at_warehouse" | "qc_done" | "problem";

export interface PurchasingPartner {
  readonly name: "manual" | "api";
  submitOrder(order: PartnerOrderPayload): Promise<{ partnerOrderId: string | null }>;
  getStatus(partnerOrderId: string): Promise<PartnerStatus>;
}
