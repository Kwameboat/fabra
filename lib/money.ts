/**
 * Money helpers. Amounts are integers in minor units (pesewas, fen, cents).
 * Never use floats for stored amounts.
 */
export type Currency = "GHS" | "CNY" | "USD";

export interface Money {
  amountMinor: number;
  currency: Currency;
}

const MINOR_DIGITS: Record<Currency, number> = { GHS: 2, CNY: 2, USD: 2 };

export function assertMinor(n: number): void {
  if (!Number.isSafeInteger(n)) throw new Error(`Amount must be a safe integer in minor units, got ${n}`);
}

/** Parse a decimal string like "12.50" into minor units without float error. */
export function parseMajor(input: string, currency: Currency = "GHS"): number {
  const digits = MINOR_DIGITS[currency];
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(input.trim().replace(/,/g, ""));
  if (!m) throw new Error(`Invalid amount: ${input}`);
  const [, sign, whole, frac = ""] = m;
  if (frac.length > digits) throw new Error(`Too many decimal places for ${currency}: ${input}`);
  const minor = Number(whole) * 10 ** digits + Number(frac.padEnd(digits, "0") || "0");
  assertMinor(minor);
  return sign ? -minor : minor;
}

/** Format minor units for display, e.g. 123450 GHS -> "GH₵1,234.50". */
export function formatMoney(amountMinor: number, currency: Currency = "GHS"): string {
  assertMinor(amountMinor);
  const digits = MINOR_DIGITS[currency];
  const formatted = new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
  return formatted;
}

/** Round up to the next multiple of `step` minor units (e.g. 100 = 1 GHS). */
export function roundUpTo(amountMinor: number, step: number): number {
  assertMinor(amountMinor);
  if (step <= 0) throw new Error("step must be positive");
  return Math.ceil(amountMinor / step) * step;
}
