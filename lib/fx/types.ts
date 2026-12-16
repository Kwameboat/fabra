import { z } from "zod";

export const FX_PAIRS = ["CNY_GHS", "USD_GHS"] as const;
export type FxPair = (typeof FX_PAIRS)[number];

export const fxRatesSchema = z.object({
  CNY_GHS: z.string().regex(/^\d+(\.\d{1,10})?$/),
  USD_GHS: z.string().regex(/^\d+(\.\d{1,10})?$/),
});
/** Rates used for a quote, stored with it. */
export type FxRates = z.infer<typeof fxRatesSchema>;

export interface FxProvider {
  readonly name: string;
  fetchRates(): Promise<FxRates>;
}
