/** Exact decimal helpers for FX rates (strings like "2.0512") using BigInt fixed point. */
export const RATE_SCALE = 10n ** 10n;

export function rateToScaled(rate: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,10}))?$/.exec(rate.trim());
  if (!m) throw new Error(`Invalid FX rate: ${rate}`);
  const [, whole, frac = ""] = m;
  const scaled = BigInt(whole!) * RATE_SCALE + BigInt(frac.padEnd(10, "0"));
  if (scaled <= 0n) throw new Error(`FX rate must be positive: ${rate}`);
  return scaled;
}

/** ceil(a / b) for positive bigints. */
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new Error("divisor must be positive");
  if (a <= 0n) return a / b; // amounts here are never negative; floor == ceil for 0
  return (a + b - 1n) / b;
}

/**
 * Convert an amount in minor units from one 2-decimal currency to another with an optional
 * margin in basis points. Rounds up (never under-charge).
 */
export function convertMinor(amountMinor: number, rate: string, marginBps = 0): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error(`Invalid amount ${amountMinor}`);
  const numerator = BigInt(amountMinor) * rateToScaled(rate) * BigInt(10_000 + marginBps);
  return Number(ceilDiv(numerator, RATE_SCALE * 10_000n));
}

/** Multiply minor units by basis points, rounding up. */
export function applyBps(amountMinor: number, bps: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error(`Invalid amount ${amountMinor}`);
  if (!Number.isInteger(bps) || bps < 0) throw new Error(`Invalid bps ${bps}`);
  return Number(ceilDiv(BigInt(amountMinor) * BigInt(bps), 10_000n));
}
