import "server-only";
import { env } from "@/lib/env";
import { BuyEasyPartner } from "./buyeasy";
import { ElimPartner } from "./elim";
import { PartnerError, type PartnerStatus, type PurchasingPartner, type SubmitResult, type WarehouseAddress } from "./types";

/** Default: the order waits in the admin queue and staff buy it by hand. */
export class ManualPartner implements PurchasingPartner {
  readonly name = "manual" as const;
  async submitOrder(): Promise<SubmitResult> {
    return { partnerOrderId: null };
  }
  async getStatus(): Promise<PartnerStatus> {
    return "pending";
  }
}

export const PARTNERS = ["manual", "elim", "buyeasy"] as const;
export type PartnerName = (typeof PARTNERS)[number];
export const PARTNER_LABELS: Record<PartnerName, string> = { manual: "Staff (by hand)", elim: "Elim", buyeasy: "BuyEasy" };

export function getPartner(name: PartnerName): PurchasingPartner {
  const e = env();
  if (name === "elim") {
    if (!e.ELIM_API_URL || !e.ELIM_API_KEY) throw new PartnerError("Elim is not set up yet (ELIM_API_URL, ELIM_API_KEY).");
    return new ElimPartner({ baseUrl: e.ELIM_API_URL, apiKey: e.ELIM_API_KEY, autoPay: e.ELIM_AUTO_PAY, priceToleranceBps: e.PARTNER_PRICE_TOLERANCE_BPS });
  }
  if (name === "buyeasy") {
    if (!e.BUYEASY_APP_KEY || !e.BUYEASY_TOKEN) throw new PartnerError("BuyEasy is not set up yet (BUYEASY_APP_KEY, BUYEASY_TOKEN).");
    return new BuyEasyPartner({ baseUrl: e.BUYEASY_API_URL, appKey: e.BUYEASY_APP_KEY, token: e.BUYEASY_TOKEN });
  }
  return new ManualPartner();
}

export function chinaWarehouse(): WarehouseAddress {
  const e = env();
  const w = { name: e.CHINA_WAREHOUSE_NAME, phone: e.CHINA_WAREHOUSE_PHONE, province: e.CHINA_WAREHOUSE_PROVINCE, city: e.CHINA_WAREHOUSE_CITY, district: e.CHINA_WAREHOUSE_DISTRICT, address: e.CHINA_WAREHOUSE_ADDRESS, postcode: e.CHINA_WAREHOUSE_POSTCODE };
  if (!w.address || !w.phone || !w.city) throw new PartnerError("Set the China warehouse address (CHINA_WAREHOUSE_*) before sending orders to a buying partner.");
  return w;
}

export { PartnerError } from "./types";
