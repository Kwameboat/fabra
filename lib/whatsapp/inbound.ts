import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { chat } from "@/lib/ai/agent";
import { ChatLimitError } from "@/lib/ai/limits";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { ImageError, MAX_UPLOAD_BYTES, sanitizeImage } from "@/lib/images/sanitize";
import { logger } from "@/lib/logger";
import { cloud, queueWhatsAppText } from "@/lib/notifications/whatsapp";
import { toE164 } from "@/lib/phone";
import { getStorage } from "@/lib/storage";
import { keywordOf, toWhatsAppText } from "./format";

/** Meta only allows free-form replies within 24 hours of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A WhatsApp chat older than this starts a fresh assistant conversation (keeps context small). */
const CONVERSATION_IDLE_MS = SERVICE_WINDOW_MS;

export interface InboundMessage {
  waMessageId: string;
  fromPhone: string;
  type: string;
  text: string | null;
  mediaId: string | null;
}

type Raw = Record<string, unknown> & { id: string; from: string; type: string };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Pulls what we need out of a Cloud API `messages[]` entry. Unknown numbers are dropped. */
export function parseInbound(raw: Raw): InboundMessage | null {
  const fromPhone = toE164(`+${raw.from.replace(/^\+/, "")}`);
  if (!fromPhone) return null;
  let text: string | null = null;
  let mediaId: string | null = null;
  switch (raw.type) {
    case "text":
      text = str(obj(raw.text).body);
      break;
    case "image":
      mediaId = str(obj(raw.image).id);
      text = str(obj(raw.image).caption);
      break;
    case "interactive": {
      const i = obj(raw.interactive);
      text = str(obj(i.button_reply).title) ?? str(obj(i.list_reply).title);
      break;
    }
    case "button":
      text = str(obj(raw.button).text);
      break;
  }
  return { waMessageId: raw.id, fromPhone, type: raw.type, text: text?.slice(0, 4000) ?? null, mediaId };
}

/** Stores new inbound messages; returns ids of the rows that were new (re-deliveries are skipped). */
export async function recordInbound(messages: InboundMessage[]): Promise<string[]> {
  if (!messages.length) return [];
  const rows = await db
    .insert(schema.whatsappInbound)
    .values(messages)
    .onConflictDoNothing({ target: schema.whatsappInbound.waMessageId })
    .returning({ id: schema.whatsappInbound.id });
  return rows.map((r) => r.id);
}

/** True when a free-form message may be sent to this number now. */
export async function inServiceWindow(phone: string, now = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ at: schema.whatsappInbound.receivedAt })
    .from(schema.whatsappInbound)
    .where(eq(schema.whatsappInbound.fromPhone, phone))
    .orderBy(desc(schema.whatsappInbound.receivedAt))
    .limit(1);
  return !!row && now.getTime() - row.at.getTime() < SERVICE_WINDOW_MS;
}

const UNSUPPORTED = "I can read text messages and photos. Please type your question, or send a product link or a photo of what you want.";
const PHOTO_FAILED = "I couldn't open that photo. Please send it again, or send a product link instead.";
const FAILED = "Sorry, something went wrong on our side. Please try again in a few minutes.";

type Status = "answered" | "handed_off" | "opted_out" | "ignored" | "failed";

/**
 * Answers one inbound message with the assistant (same agent and tools as the app) and queues the
 * reply. Returns the notification id to deliver, or null when nothing should be sent.
 * Runs once per message: the row is claimed first, so job retries don't answer twice.
 */
export async function answerInbound(inboundId: string): Promise<string | null> {
  const [msg] = await db
    .update(schema.whatsappInbound)
    .set({ status: "processing" })
    .where(and(eq(schema.whatsappInbound.id, inboundId), eq(schema.whatsappInbound.status, "received")))
    .returning();
  if (!msg) return null;

  const finish = async (status: Status, extra: { conversationId?: string; userId?: string | null; error?: string } = {}) => {
    await db
      .update(schema.whatsappInbound)
      .set({ status, processedAt: new Date(), conversationId: extra.conversationId, userId: extra.userId ?? undefined, error: extra.error?.slice(0, 500) })
      .where(eq(schema.whatsappInbound.id, msg.id));
  };

  const [user] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.phone, msg.fromPhone), isNull(schema.users.deletedAt)));
  const userId = user?.id ?? null;
  const reply = (body: string) => queueWhatsAppText({ toPhone: msg.fromPhone, body, userId });

  if (env().WHATSAPP_MODE === "live") cloud().markRead(msg.waMessageId).catch(() => undefined);

  try {
    const keyword = keywordOf(msg.text);
    if (keyword) {
      if (user) await db.update(schema.users).set({ whatsappOptIn: keyword === "start", updatedAt: new Date() }).where(eq(schema.users.id, user.id));
      await finish("opted_out", { userId });
      return reply(
        keyword === "stop"
          ? "Done. You won't get order updates on WhatsApp any more. Send START to turn them back on. You can still message us here any time."
          : "Done. You'll get your order updates on WhatsApp again.",
      );
    }

    const supported = msg.type === "text" || msg.type === "image" || ((msg.type === "interactive" || msg.type === "button") && msg.text);
    if (!supported) {
      await finish("ignored", { userId });
      return reply(UNSUPPORTED);
    }

    const conversation = await openWhatsAppConversation(msg.fromPhone, userId, msg.text);

    // A person from the team has taken over: keep the message for them and let the assistant stay quiet.
    const [ticket] = await db
      .select({ id: schema.supportTickets.id })
      .from(schema.supportTickets)
      .where(and(eq(schema.supportTickets.conversationId, conversation.id), inArray(schema.supportTickets.status, ["open", "pending"])))
      .limit(1);
    let imagePath: string | null = null;
    if (msg.mediaId) {
      imagePath = await savePhoto(msg.mediaId, msg.fromPhone);
      if (!imagePath && !msg.text) {
        await finish("failed", { conversationId: conversation.id, userId, error: "photo download failed" });
        return reply(PHOTO_FAILED);
      }
    }
    if (ticket) {
      await db.insert(schema.messages).values({ conversationId: conversation.id, role: "user", content: msg.text ?? "(photo)", imagePath });
      await db.update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, conversation.id));
      await db.update(schema.supportTickets).set({ status: "open", updatedAt: new Date() }).where(eq(schema.supportTickets.id, ticket.id));
      await finish("handed_off", { conversationId: conversation.id, userId });
      return null;
    }

    try {
      const out = await chat({
        conversationId: conversation.id,
        userId,
        anonId: userId ? null : anonIdFor(msg.fromPhone),
        text: msg.text ?? "",
        imagePath,
        channel: "whatsapp",
      });
      await finish(out.handedOff ? "handed_off" : "answered", { conversationId: conversation.id, userId });
      const sources = out.sources.filter((s) => s.kind !== "web" || !out.content.includes(s.url));
      return reply(toWhatsAppText(out.content, sources, env().APP_URL));
    } catch (err) {
      if (err instanceof ChatLimitError) {
        await finish("ignored", { conversationId: conversation.id, userId, error: err.code });
        return reply(err.message);
      }
      throw err;
    }
  } catch (err) {
    logger.error({ err: (err as Error).message }, "WhatsApp inbound failed");
    await finish("failed", { userId, error: (err as Error).message });
    return reply(FAILED);
  }
}

/** Guests on WhatsApp are keyed by their number (no cookie). */
export const anonIdFor = (phone: string) => `wa:${phone}`;

async function openWhatsAppConversation(phone: string, userId: string | null, firstText: string | null) {
  const since = new Date(Date.now() - CONVERSATION_IDLE_MS);
  const owner = userId ? eq(schema.conversations.userId, userId) : and(isNull(schema.conversations.userId), eq(schema.conversations.anonId, anonIdFor(phone)));
  const [existing] = await db
    .select()
    .from(schema.conversations)
    .where(and(eq(schema.conversations.channel, "whatsapp"), owner, gt(schema.conversations.lastMessageAt, since)))
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(schema.conversations)
    .values({ userId, anonId: userId ? null : anonIdFor(phone), channel: "whatsapp", contactPhone: phone, title: firstText?.slice(0, 80) || "WhatsApp photo" })
    .returning();
  return created!;
}

/** Downloads, cleans and stores a customer photo for image search. Null when it can't be used. */
async function savePhoto(mediaId: string, phone: string): Promise<string | null> {
  if (env().WHATSAPP_MODE !== "live") return null; // mock mode has no media to fetch
  try {
    const { bytes } = await cloud().downloadMedia(mediaId, MAX_UPLOAD_BYTES);
    const img = await sanitizeImage(Buffer.from(bytes), 1280);
    const path = `chat/wa-${phone.replace(/\D/g, "")}/${randomUUID()}.webp`;
    await getStorage().upload("search-images", path, img.bytes, img.contentType);
    return path;
  } catch (err) {
    logger.warn({ err: (err as Error).message, image: err instanceof ImageError }, "WhatsApp photo not usable");
    return null;
  }
}

/** Staff reply from the admin panel (free-form, only inside the 24-hour window). */
export async function staffReply(conversationId: string, body: string, staffId: string): Promise<string> {
  const text = body.trim().slice(0, 4000);
  if (!text) throw new WhatsAppReplyError("Type a reply.");
  const [c] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId));
  if (!c || c.channel !== "whatsapp" || !c.contactPhone) throw new WhatsAppReplyError("This is not a WhatsApp conversation.");
  if (!(await inServiceWindow(c.contactPhone))) {
    throw new WhatsAppReplyError("The customer's last message was more than 24 hours ago, so WhatsApp only allows approved templates. Call them, or wait for them to write again.");
  }
  await db.insert(schema.messages).values({ conversationId, role: "assistant", content: text, staffId });
  // A person is now talking to the customer: keep the assistant quiet until staff hand the chat back.
  const [open] = await db
    .select({ id: schema.supportTickets.id })
    .from(schema.supportTickets)
    .where(and(eq(schema.supportTickets.conversationId, conversationId), inArray(schema.supportTickets.status, ["open", "pending"])))
    .limit(1);
  if (!open) await db.insert(schema.supportTickets).values({ userId: c.userId, conversationId, summary: "Staff took over the WhatsApp chat", status: "pending", assignedTo: staffId });
  await db.update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, conversationId));
  return queueWhatsAppText({ toPhone: c.contactPhone, body: text, userId: c.userId });
}

/** Lets the assistant answer this WhatsApp chat again (closes its open tickets). */
export async function resumeAssistant(conversationId: string, staffId: string) {
  await db
    .update(schema.supportTickets)
    .set({ status: "resolved", assignedTo: staffId, updatedAt: new Date() })
    .where(and(eq(schema.supportTickets.conversationId, conversationId), inArray(schema.supportTickets.status, ["open", "pending"])));
}

export class WhatsAppReplyError extends Error {}

/** Counts for the admin dashboard. */
export async function inboundStats(since: Date) {
  const rows = await db
    .select({ status: schema.whatsappInbound.status, n: sql<number>`count(*)::int` })
    .from(schema.whatsappInbound)
    .where(gt(schema.whatsappInbound.receivedAt, since))
    .groupBy(schema.whatsappInbound.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
}
