import "server-only";
import { desc, eq, and } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { HttpFxProvider, MockFxProvider } from "./providers";
import { FX_PAIRS, type FxProvider, type FxRates } from "./types";

export function getFxProvider(): FxProvider {
  const e = env();
  if (e.FX_PROVIDER === "http" && e.FX_API_URL) return new HttpFxProvider({ url: e.FX_API_URL, apiKey: e.FX_API_KEY });
  return new MockFxProvider();
}

/**
 * Current rates: the latest stored row per pair (manual overrides are rows with source=manual
 * and win until a newer row is stored; the hourly refresh skips pairs with a recent manual row).
 * Falls back to fetching from the provider when nothing is stored yet.
 */
export async function getCurrentRates(): Promise<FxRates> {
  const result: Partial<FxRates> = {};
  for (const pair of FX_PAIRS) {
    const [base, quote] = pair.split("_") as [string, string];
    const [row] = await db
      .select({ rate: schema.fxRates.rate })
      .from(schema.fxRates)
      .where(and(eq(schema.fxRates.base, base), eq(schema.fxRates.quote, quote)))
      .orderBy(desc(schema.fxRates.fetchedAt))
      .limit(1);
    if (row) result[pair] = row.rate;
  }
  if (result.CNY_GHS && result.USD_GHS) return result as FxRates;
  return refreshRates();
}

/** Fetch from the provider and store. Called hourly by Inngest (M5) and on first use. */
export async function refreshRates(): Promise<FxRates> {
  const provider = getFxProvider();
  const rates = await provider.fetchRates();
  const source = provider.name === "mock" ? "mock" : "provider";
  await db.insert(schema.fxRates).values(
    FX_PAIRS.map((pair) => {
      const [base, quote] = pair.split("_") as [string, string];
      return { base, quote, rate: rates[pair], source } as const;
    }),
  );
  logger.info({ rates, source }, "FX rates refreshed");
  return rates;
}
