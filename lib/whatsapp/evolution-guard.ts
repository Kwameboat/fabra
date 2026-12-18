import "server-only";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { SendLimitError } from "./evolution";

type Limiter = (key: string, limit: number, windowSeconds: number) => Promise<{ ok: boolean }>;

/**
 * Safety limits for the Evolution (WhatsApp Web) link, which WhatsApp can ban for bulk or spammy
 * sending: a cap per minute and per day for the whole number, and per customer per day. Every send
 * goes through here first; a refused send throws SendLimitError (order updates retry later).
 */
export async function checkEvolutionLimits(toE164: string, e = env(), limit: Limiter = rateLimit): Promise<void> {
  const [minute, day, perNumber] = await Promise.all([
    limit("wa-evo:minute", e.EVOLUTION_MAX_PER_MINUTE, 60),
    limit("wa-evo:day", e.EVOLUTION_MAX_PER_DAY, 24 * 60 * 60),
    limit(`wa-evo:to:${toE164}`, e.EVOLUTION_MAX_PER_NUMBER_PER_DAY, 24 * 60 * 60),
  ]);
  if (!minute.ok) throw new SendLimitError("WhatsApp safety limit: too many messages this minute");
  if (!day.ok) throw new SendLimitError("WhatsApp safety limit: daily total reached");
  if (!perNumber.ok) throw new SendLimitError("WhatsApp safety limit: too many messages to this number today");
}
