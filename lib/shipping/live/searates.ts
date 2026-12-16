import { z } from "zod";
import { totalActualKg, totalCbm } from "../engine";
import type { ShippingMethod } from "../types";
import { liveCard, majorToMinor, type LiveQuoteRequest, type LiveRateAdapter } from "./types";

export interface SeaRatesConfig {
  platformId: string;
  apiKey: string;
  graphqlUrl?: string;
  tokenUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** [lat, lng] of main cargo cities and ports; SeaRates prices between coordinates. */
const PLACES: Record<string, [number, number]> = {
  "CN:guangzhou": [23.1291, 113.2644],
  "CN:shenzhen": [22.5431, 114.0579],
  "CN:yiwu": [29.3069, 120.0751],
  "CN:shanghai": [31.2304, 121.4737],
  "CN:ningbo": [29.8683, 121.544],
  "CN:foshan": [23.0215, 113.1214],
  "HK:hong kong": [22.3193, 114.1694],
  "AE:dubai": [25.2048, 55.2708],
  "GB:london": [51.5072, -0.1276],
  "US:new york": [40.7128, -74.006],
  "TR:istanbul": [41.0082, 28.9784],
  "GH:accra": [5.6037, -0.187],
  "GH:tema": [5.6698, -0.0166],
  "GH:kumasi": [6.6885, -1.6244],
  "GH:takoradi": [4.8845, -1.7554],
};
const COUNTRY_DEFAULT: Record<string, string> = { CN: "guangzhou", HK: "hong kong", AE: "dubai", GB: "london", US: "new york", TR: "istanbul", GH: "tema" };

export function coordinatesFor(country: string, city?: string): [number, number] | null {
  const c = country.toUpperCase();
  const key = city?.trim().toLowerCase();
  return (key && PLACES[`${c}:${key}`]) || (COUNTRY_DEFAULT[c] ? PLACES[`${c}:${COUNTRY_DEFAULT[c]}`]! : null);
}

const QUERY = `query FabraRates($shippingType: ShippingType!, $from: [Float], $to: [Float], $date: String, $weight: Float, $volume: Float, $container: Container) {
  rates(shippingType: $shippingType, coordinatesFrom: $from, coordinatesTo: $to, date: $date, weight: $weight, weightUnit: KG, volume: $volume, volumeUnit: M3, container: $container, includedServices: p2p) {
    general { totalPrice totalCurrency totalTransitTime validityTo indicative expired }
    points { provider }
  }
}`;

const rateSchema = z
  .object({
    general: z.object({ totalPrice: z.union([z.number(), z.string()]).nullish(), totalCurrency: z.string().nullish(), totalTransitTime: z.union([z.number(), z.string()]).nullish(), expired: z.boolean().nullish() }).loose(),
    points: z.array(z.object({ provider: z.string().nullish() }).loose()).nullish(),
  })
  .loose();
const responseSchema = z.object({ data: z.object({ rates: z.array(rateSchema).nullish() }).loose().nullish(), errors: z.array(z.object({ message: z.string() }).loose()).nullish() }).loose();

const MODES: Array<{ method: ShippingMethod; shippingType: "AIR" | "LCL" | "FCL"; container?: "ST20" | "HC40" }> = [
  { method: "air", shippingType: "AIR" },
  { method: "sea_lcl", shippingType: "LCL" },
  { method: "sea_fcl_20", shippingType: "FCL", container: "ST20" },
  { method: "sea_fcl_40", shippingType: "FCL", container: "HC40" },
];

/**
 * SeaRates Logistics Explorer (rates.searates.com/graphql): air, LCL and FCL prices from 100+
 * forwarders. Port-to-port prices: destination charges in Ghana (port, clearing) come from the
 * rate card fees and duty config, not from here. Cheapest non-expired rate per mode is used.
 */
export class SeaRatesRates implements LiveRateAdapter {
  readonly name = "searates";
  private token: { value: string; until: number } | null = null;
  constructor(private readonly cfg: SeaRatesConfig) {}

  private get f() {
    return this.cfg.fetchImpl ?? fetch;
  }

  private async bearer(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    const url = new URL(this.cfg.tokenUrl ?? "https://www.searates.com/auth/platform-token");
    url.searchParams.set("id", this.cfg.platformId);
    url.searchParams.set("api_key", this.cfg.apiKey);
    const res = await this.f(url, { signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 8000) });
    if (!res.ok) throw new Error(`SeaRates token failed (${res.status})`);
    const json = (await res.json()) as Record<string, unknown>;
    const value = [json["s-token"], json.token, json.access_token].find((v): v is string => typeof v === "string" && v.length > 0);
    if (!value) throw new Error("SeaRates returned no token");
    this.token = { value, until: Date.now() + 50 * 60_000 };
    return value;
  }

  async quote(req: LiveQuoteRequest) {
    const from = coordinatesFor(req.origin.country, req.origin.city);
    const to = coordinatesFor(req.destination.country, req.destination.city);
    if (!from || !to) return [];
    const kg = totalActualKg(req.packages);
    const cbm = Math.max(0.1, Math.round(totalCbm(req.packages) * 1000) / 1000);
    const token = await this.bearer();
    const results = await Promise.all(
      MODES.filter((m) => m.shippingType !== "FCL" || cbm >= 10).map(async (m) => {
        const res = await this.f(this.cfg.graphqlUrl ?? "https://rates.searates.com/graphql", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ query: QUERY, variables: { shippingType: m.shippingType, from, to, date: req.date, weight: m.shippingType === "FCL" ? null : kg, volume: m.shippingType === "LCL" ? cbm : null, container: m.container ?? null } }),
          signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 8000),
        });
        if (!res.ok) throw new Error(`SeaRates rates failed (${res.status})`);
        const json = responseSchema.parse(await res.json());
        const best = (json.data?.rates ?? [])
          .filter((r) => !r.general.expired && (r.general.totalCurrency === "USD" || r.general.totalCurrency === "GHS"))
          .map((r) => ({ r, minor: majorToMinor(r.general.totalPrice) }))
          .filter((x): x is { r: (typeof x)["r"]; minor: number } => x.minor !== null && x.minor > 0)
          .sort((a, b) => a.minor - b.minor)[0];
        if (!best) return null;
        const days = Number(best.r.general.totalTransitTime);
        const provider = best.r.points?.find((p) => p.provider)?.provider ?? "SeaRates forwarder";
        return liveCard({
          source: this.name,
          product: m.method,
          name: `${provider} via SeaRates`,
          forwarder: `${provider} (live rate, port to port)`,
          method: m.method,
          req,
          priceMinor: best.minor,
          currency: best.r.general.totalCurrency as "USD" | "GHS",
          transitDaysMin: Number.isFinite(days) && days > 0 ? days : m.method === "air" ? 5 : 35,
          transitDaysMax: Number.isFinite(days) && days > 0 ? days + (m.method === "air" ? 3 : 10) : m.method === "air" ? 10 : 50,
        });
      }),
    );
    return results.filter((c) => c !== null);
  }
}
