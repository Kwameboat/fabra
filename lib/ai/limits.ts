import "server-only";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { spendTodayUsd } from "./usage";

/** Chat limits. Logged-out visitors get fewer messages; sharing a WhatsApp number unlocks more. */
export const CHAT_LIMITS = {
  perMinute: { user: 8, anon: 5 },
  perDay: { user: 150, anon: 15, anonWithPhone: 40 },
} as const;

export class ChatLimitError extends Error {
  constructor(
    message: string,
    readonly code: "RATE" | "DAILY" | "DAILY_ANON" | "SPEND_CAP",
  ) {
    super(message);
    this.name = "ChatLimitError";
  }
}

export async function assertChatAllowed(who: { userId: string | null; anonId: string | null; hasPhone?: boolean }) {
  const key = who.userId ? `chat:u:${who.userId}` : `chat:a:${who.anonId ?? "unknown"}`;
  const minute = await rateLimit(`${key}:m`, who.userId ? CHAT_LIMITS.perMinute.user : CHAT_LIMITS.perMinute.anon, 60);
  if (!minute.ok) throw new ChatLimitError("You're sending messages quickly. Please wait a minute and try again.", "RATE");
  const dayLimit = who.userId ? CHAT_LIMITS.perDay.user : who.hasPhone ? CHAT_LIMITS.perDay.anonWithPhone : CHAT_LIMITS.perDay.anon;
  const day = await rateLimit(`${key}:d`, dayLimit, 86_400);
  if (!day.ok) {
    if (!who.userId && !who.hasPhone) throw new ChatLimitError("You've reached today's limit for guests. Share your WhatsApp number to keep chatting, or sign in.", "DAILY_ANON");
    throw new ChatLimitError("You've reached today's message limit. Please come back tomorrow, or chat with our team on WhatsApp.", "DAILY");
  }
  const cap = env().AI_DAILY_SPEND_CAP_USD;
  if (cap > 0 && (await spendTodayUsd()) >= cap) {
    throw new ChatLimitError("The assistant is resting for today. Please try again tomorrow, or chat with our team on WhatsApp.", "SPEND_CAP");
  }
}
