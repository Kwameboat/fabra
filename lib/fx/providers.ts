import { z } from "zod";
import type { FxProvider, FxRates } from "./types";

/** Fixed placeholder rates for dev/tests. NOT real market rates. */
export class MockFxProvider implements FxProvider {
  readonly name = "mock";
  constructor(private readonly rates: FxRates = { CNY_GHS: "2.0500", USD_GHS: "14.8000" }) {}
  async fetchRates() {
    return this.rates;
  }
}

/**
 * Generic HTTP FX provider for APIs that return `{ rates: { GHS: number, CNY: number } }` with USD base
 * (e.g. open.er-api.com, exchangerate.host, Open Exchange Rates). Configure FX_API_URL (+ FX_API_KEY).
 * CNY->GHS is derived as USD_GHS / USD_CNY.
 */
export class HttpFxProvider implements FxProvider {
  readonly name = "http";
  constructor(private readonly cfg: { url: string; apiKey?: string; fetchImpl?: typeof fetch }) {}

  async fetchRates(): Promise<FxRates> {
    const res = await (this.cfg.fetchImpl ?? fetch)(this.cfg.url, {
      headers: this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {},
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`FX API error ${res.status}`);
    const body = z
      .object({ rates: z.object({ GHS: z.number().positive(), CNY: z.number().positive() }) })
      .parse(await res.json());
    return {
      USD_GHS: body.rates.GHS.toFixed(6),
      CNY_GHS: (body.rates.GHS / body.rates.CNY).toFixed(6),
    };
  }
}
