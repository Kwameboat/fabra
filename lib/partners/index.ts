import "server-only";
import { env } from "@/lib/env";
import type { PartnerOrderPayload, PartnerStatus, PurchasingPartner } from "./types";

/** Default: the order waits in the admin queue and staff buy it by hand. */
export class ManualPartner implements PurchasingPartner {
  readonly name = "manual" as const;
  async submitOrder(): Promise<{ partnerOrderId: string | null }> {
    return { partnerOrderId: null };
  }
  async getStatus(): Promise<PartnerStatus> {
    return "pending";
  }
}

/** Skeleton for a buying agent with an API (M9). */
export class ApiPartner implements PurchasingPartner {
  readonly name = "api" as const;
  constructor(private readonly cfg: { baseUrl: string; apiKey: string; fetchImpl?: typeof fetch }) {}

  async submitOrder(order: PartnerOrderPayload): Promise<{ partnerOrderId: string | null }> {
    // TODO(M9): map to the partner's order format once we have their API docs.
    const res = await (this.cfg.fetchImpl ?? fetch)(`${this.cfg.baseUrl}/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Partner submitOrder failed (${res.status})`);
    const json = (await res.json()) as { id?: string };
    if (!json.id) throw new Error("Partner did not return an order id");
    return { partnerOrderId: json.id };
  }

  async getStatus(partnerOrderId: string): Promise<PartnerStatus> {
    // TODO(M9): map the partner's statuses.
    const res = await (this.cfg.fetchImpl ?? fetch)(`${this.cfg.baseUrl}/orders/${encodeURIComponent(partnerOrderId)}`, {
      headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Partner getStatus failed (${res.status})`);
    const json = (await res.json()) as { status?: string };
    const known: PartnerStatus[] = ["pending", "purchasing", "purchased", "at_warehouse", "qc_done", "problem"];
    return known.includes(json.status as PartnerStatus) ? (json.status as PartnerStatus) : "pending";
  }
}

export const PARTNERS = ["manual", "api"] as const;
export type PartnerName = (typeof PARTNERS)[number];

export function getPartner(name: PartnerName): PurchasingPartner {
  const e = env();
  if (name === "api") return new ApiPartner({ baseUrl: e.PARTNER_API_URL, apiKey: e.PARTNER_API_KEY });
  return new ManualPartner();
}
