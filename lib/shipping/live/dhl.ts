import { z } from "zod";
import { liveCard, majorToMinor, type LiveQuoteRequest, type LiveRateAdapter } from "./types";

export interface DhlConfig {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  accountNumber: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const productSchema = z
  .object({
    productName: z.string().optional(),
    productCode: z.string().optional(),
    totalPrice: z.array(z.object({ currencyType: z.string().optional(), priceCurrency: z.string().optional(), price: z.number().optional() }).loose()).default([]),
    deliveryCapabilities: z.object({ totalTransitDays: z.union([z.string(), z.number()]).optional() }).loose().optional(),
  })
  .loose();
const ratesSchema = z.object({ products: z.array(productSchema).default([]) }).loose();

/** Default city when the customer gives none (DHL needs a city; Ghana has no postcodes). */
const DEFAULT_CITY: Record<string, string> = { GH: "Accra", CN: "Guangzhou", AE: "Dubai", GB: "London", US: "New York", TR: "Istanbul" };

/**
 * DHL Express MyDHL API rating (POST /rates): door-to-door express prices for the account,
 * multi-piece, metric. Needs a DHL Express account number and API credentials from DHL.
 * Picks the cheapest product DHL offers for the shipment (usually EXPRESS WORLDWIDE).
 */
export class DhlExpressRates implements LiveRateAdapter {
  readonly name = "dhl_express";
  constructor(private readonly cfg: DhlConfig) {}

  async quote(req: LiveQuoteRequest) {
    const originCity = req.origin.city || DEFAULT_CITY[req.origin.country];
    const destCity = req.destination.city || DEFAULT_CITY[req.destination.country];
    const pieces = req.packages.reduce((n, p) => n + Math.max(1, p.quantity ?? 1), 0);
    if (!originCity || !destCity || pieces > 99 || req.cargoType === "batteries" || req.cargoType === "liquids") return [];
    const body = {
      customerDetails: {
        shipperDetails: { postalCode: "", cityName: originCity, countryCode: req.origin.country },
        receiverDetails: { postalCode: "", cityName: destCity, countryCode: req.destination.country },
      },
      accounts: [{ typeCode: "shipper", number: this.cfg.accountNumber }],
      plannedShippingDateAndTime: `${req.date}T12:00:00 GMT+00:00`,
      unitOfMeasurement: "metric",
      isCustomsDeclarable: true,
      packages: req.packages.flatMap((p) => Array.from({ length: Math.max(1, p.quantity ?? 1) }, () => ({ weight: p.weightKg, dimensions: { length: Math.ceil(p.lengthCm), width: Math.ceil(p.widthCm), height: Math.ceil(p.heightCm) } }))),
    };
    const res = await (this.cfg.fetchImpl ?? fetch)(`${this.cfg.baseUrl.replace(/\/$/, "")}/rates`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${this.cfg.apiKey}:${this.cfg.apiSecret}`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 8000),
    });
    if (res.status === 404 || res.status === 400) return []; // no service for this lane
    if (!res.ok) throw new Error(`DHL rates failed (${res.status})`);
    const { products } = ratesSchema.parse(await res.json());
    const priced = products
      .map((p) => {
        const price = p.totalPrice.find((t) => t.currencyType === "BILLC") ?? p.totalPrice[0];
        const currency = price?.priceCurrency;
        const minor = majorToMinor(price?.price);
        if (minor === null || (currency !== "USD" && currency !== "GHS")) return null;
        const days = Number(p.deliveryCapabilities?.totalTransitDays);
        return { p, minor, currency: currency as "USD" | "GHS", days: Number.isFinite(days) && days > 0 ? days : null };
      })
      .filter((x) => x !== null)
      .sort((a, b) => a.minor - b.minor);
    const best = priced[0];
    if (!best) return [];
    return [
      liveCard({
        source: this.name,
        product: best.p.productCode,
        name: `DHL ${best.p.productName ?? "Express"}`,
        forwarder: "DHL Express (live rate)",
        method: "express",
        req,
        priceMinor: best.minor,
        currency: best.currency,
        transitDaysMin: best.days ?? 3,
        transitDaysMax: (best.days ?? 3) + 2,
      }),
    ];
  }
}
