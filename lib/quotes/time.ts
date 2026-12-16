export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

/** "23h 14m", "45m", or "expired" */
export function formatRemaining(expiresAt: Date, now: Date = new Date()): string {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return "expired";
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function isQuoteExpired(quote: { expiresAt: Date; status: string }, now: Date = new Date()): boolean {
  return quote.status === "expired" || quote.expiresAt.getTime() <= now.getTime();
}
