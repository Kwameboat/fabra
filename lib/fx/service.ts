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

/** Without Inngest's hourly refresh (JOBS_MODE=inline), provider rates older than this are refetched on use. */
const STALE_MS = 6 * 3600_000;

/**
 * Current rates: the latest stored row per pair (manual overrides are rows with source=manual
 * and win until a newer row is stored; the hourly refresh skips pairs with a recent manual row).
 * Fetches from the provider when nothing is stored yet, when a live provider is configured but
 * the stored rate is still the mock placeholder, or when a provider rate is over 6 hours old
 * (deploys without Inngest have no hourly job). If that fetch fails, the stored rate is used.
 */
export async function getCurrentRates(): Promise<FxRates> {
  const result: Partial<FxRates> = {};
  const live = getFxProvider().name !== "mock";
  let stale = false;
  for (const pair of FX_PAIRS) {
    const [base, quote] = pair.split("_") as [string, string];
    const [row] = await db
      .select({ rate: schema.fxRates.rate, source: schema.fxRates.source, fetchedAt: schema.fxRates.fetchedAt })
      .from(schema.fxRates)
      .where(and(eq(schema.fxRates.base, base), eq(schema.fxRates.quote, quote)))
      .orderBy(desc(schema.fxRates.fetchedAt))
      .limit(1);
    if (!row) continue;
    result[pair] = row.rate;
    if (live && (row.source === "mock" || (row.source === "provider" && Date.now() - row.fetchedAt.getTime() > STALE_MS))) stale = true;
  }
  const complete = Boolean(result.CNY_GHS && result.USD_GHS);
  if (complete && !stale) return result as FxRates;
  if (!complete) return refreshRates();
  try {
    return await refreshRates();
  } catch (err) {
    logger.warn({ err: String(err) }, "FX refresh failed; using the stored rates");
    return result as FxRates;
  }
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
