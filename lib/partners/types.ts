export interface PartnerOrderLine {
  platform: string;
  productId: string;
  skuId: string | null;
  quantity: number;
  title: string;
  sourceUrl?: string;
  /** Price we quoted the customer for one unit, CNY fen. Used to catch price rises before paying. */
  unitPriceFen: number;
}

/** Where the seller ships to: the forwarder's consolidation warehouse in China. */
export interface WarehouseAddress {
  name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  address: string;
  postcode: string;
}

export interface PartnerOrderPayload {
  orderId: string;
  orderNumber: string;
  shippingMethod: "air" | "sea";
  lines: PartnerOrderLine[];
  warehouse: WarehouseAddress;
}

export type PartnerStatus = "pending" | "purchasing" | "purchased" | "at_warehouse" | "qc_done" | "problem";

export interface SubmitResult {
  /** One id per marketplace order the partner created, joined with "," (null for manual). */
  partnerOrderId: string | null;
  /** Something staff must do or know (e.g. "approve payment in the Elim dashboard"). */
  note?: string;
}

export interface PurchasingPartner {
  readonly name: "manual" | "elim" | "buyeasy";
  submitOrder(order: PartnerOrderPayload): Promise<SubmitResult>;
  getStatus(partnerOrderId: string): Promise<PartnerStatus>;
}

export class PartnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerError";
  }
}

/** Overall status of an order bought as several marketplace orders: the least advanced one wins, problems first. */
export function combineStatuses(statuses: PartnerStatus[]): PartnerStatus {
  if (!statuses.length) return "pending";
  if (statuses.includes("problem")) return "problem";
  const order: PartnerStatus[] = ["pending", "purchasing", "purchased", "at_warehouse", "qc_done"];
  return order[Math.min(...statuses.map((s) => order.indexOf(s)))]!;
}

/** Groups lines by marketplace order (Tmall items are bought through Taobao). */
export function groupByMarketplace<K extends string>(lines: PartnerOrderLine[], map: (platform: string) => K): Map<K, PartnerOrderLine[]> {
  const out = new Map<K, PartnerOrderLine[]>();
  for (const l of lines) {
    const key = map(l.platform);
    out.set(key, [...(out.get(key) ?? []), l]);
  }
  return out;
}
