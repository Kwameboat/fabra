import "server-only";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { LaneCard } from "../estimate";
import { DhlExpressRates } from "./dhl";
import { SeaRatesRates } from "./searates";
import type { LiveQuoteRequest, LiveRateAdapter } from "./types";

let adapters: LiveRateAdapter[] | undefined;

/** Live carrier adapters that have credentials. Never used in tests (no keys there). */
export function liveAdapters(): LiveRateAdapter[] {
  if (adapters) return adapters;
  const e = env();
  adapters = [];
  if (e.DHL_EXPRESS_API_KEY && e.DHL_EXPRESS_API_SECRET && e.DHL_EXPRESS_ACCOUNT) {
    adapters.push(new DhlExpressRates({ baseUrl: e.DHL_EXPRESS_API_URL, apiKey: e.DHL_EXPRESS_API_KEY, apiSecret: e.DHL_EXPRESS_API_SECRET, accountNumber: e.DHL_EXPRESS_ACCOUNT, timeoutMs: e.LIVE_CARRIER_TIMEOUT_MS }));
  }
  if (e.SEARATES_PLATFORM_ID && e.SEARATES_API_KEY) adapters.push(new SeaRatesRates({ platformId: e.SEARATES_PLATFORM_ID, apiKey: e.SEARATES_API_KEY, timeoutMs: e.LIVE_CARRIER_TIMEOUT_MS }));
  return adapters;
}

export function setLiveAdaptersForTests(list: LiveRateAdapter[] | undefined) {
  adapters = list;
}

/**
 * Asks every live adapter in parallel. A failing or slow adapter is skipped, never fatal.
 * Port-to-port sea/air quotes get the destination and origin fees of the matching rate card
 * (same method and currency), so Ghana port and handling charges are not lost.
 */
export async function liveQuotes(req: LiveQuoteRequest, rateCards: LaneCard[], timeoutMs: number): Promise<LaneCard[]> {
  const lists = await Promise.all(
    liveAdapters().map((a) =>
      Promise.race([
        a.quote(req).catch((err) => {
          logger.warn({ source: a.name, err: (err as Error).message }, "live rate failed");
          return [] as LaneCard[];
        }),
        new Promise<LaneCard[]>((resolve) => setTimeout(() => resolve([]), timeoutMs)),
      ]),
    ),
  );
  return lists.flat().map((card) => {
    if (card.live?.source !== "searates") return card;
    const fees = rateCards.find((r) => r.method === card.method && r.currency === card.currency && r.destCountry === card.destCountry && (r.surcharges.destinationFeeMinor > 0 || r.surcharges.originFeeMinor > 0));
    return fees ? { ...card, surcharges: { ...card.surcharges, destinationFeeMinor: fees.surcharges.destinationFeeMinor, originFeeMinor: fees.surcharges.originFeeMinor } } : card;
  });
}
