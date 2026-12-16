import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { recordKnowledgeGap } from "@/lib/kb/service";
import { logger } from "@/lib/logger";
import { getStorage } from "@/lib/storage";
import { getLlm } from "./client";
import { assertChatAllowed } from "./limits";
import { systemPrompt } from "./prompts";
import { runTool, toolSpecs, type Source, type ToolResult } from "./tools";
import { LlmError, type ChatMessage, type ChatResponse, type ToolCall } from "./types";
import { recordAiUsage, usdToMicro } from "./usage";

export const MAX_TOOL_ROUNDS = 5;
const HISTORY_MESSAGES = 24;

export interface ChatInput {
  conversationId?: string | null;
  userId: string | null;
  anonId: string | null;
  text: string;
  /** Storage path (bucket search-images) of a photo uploaded with this message. */
  imagePath?: string | null;
  channel?: "app" | "web" | "whatsapp";
}

export interface ChatOutput {
  conversationId: string;
  messageId: string;
  content: string;
  sources: Source[];
  handedOff: boolean;
}

export class ConversationNotFoundError extends Error {}

type Conversation = typeof schema.conversations.$inferSelect;

/** Finds the caller's conversation (claiming a guest chat on sign-in) or starts a new one. */
async function openConversation(input: ChatInput): Promise<Conversation> {
  if (input.conversationId) {
    const [c] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, input.conversationId));
    const owns = c && ((input.userId && c.userId === input.userId) || (!c.userId && input.anonId && c.anonId === input.anonId));
    if (!c || !owns) throw new ConversationNotFoundError("Conversation not found");
    if (!c.userId && input.userId) {
      const [claimed] = await db.update(schema.conversations).set({ userId: input.userId }).where(eq(schema.conversations.id, c.id)).returning();
      return claimed!;
    }
    return c;
  }
  const [c] = await db
    .insert(schema.conversations)
    .values({ userId: input.userId, anonId: input.userId ? null : input.anonId, channel: input.channel ?? "app", title: input.text.slice(0, 80) || "Photo search" })
    .returning();
  return c!;
}

const photoMarker = (path: string) => `[photo:${path}]`;

/** Rebuilds model messages from stored rows (oldest first), keeping tool call pairs intact. */
function toChatMessages(rows: Array<typeof schema.messages.$inferSelect>): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of rows) {
    if (m.role === "user") out.push({ role: "user", content: `${m.content ?? ""}${m.imagePath ? `\n${photoMarker(m.imagePath)}` : ""}`.trim() });
    else if (m.role === "assistant") out.push({ role: "assistant", content: m.content, toolCalls: (m.toolCalls as ToolCall[] | null) ?? undefined });
    else if (m.role === "tool" && m.toolCallId && m.toolName) out.push({ role: "tool", toolCallId: m.toolCallId, name: m.toolName, content: m.content ?? "{}" });
  }
  // Drop leading tool results whose assistant call was cut off by the history window.
  while (out[0] && out[0].role !== "user") out.shift();
  return out;
}

function topicOf(q: string): string {
  const s = q.toLowerCase();
  if (/duty|customs|clear|gra|tariff|import/.test(s)) return "customs";
  if (/ship|freight|cbm|air|sea|container|courier/.test(s)) return "shipping";
  if (/pay|momo|mobile money|card|alipay|wechat|bank|fx|rate/.test(s)) return "payments";
  if (/1688|taobao|alibaba|supplier|moq|scam|china|sourc/.test(s)) return "buying";
  if (/business|shop|sell|margin|instagram|tiktok|register/.test(s)) return "business";
  return "other";
}

export async function chat(input: ChatInput): Promise<ChatOutput> {
  const text = input.text.trim().slice(0, 4000);
  if (!text && !input.imagePath) throw new Error("Empty message");
  const conversation = await openConversation(input);
  await assertChatAllowed({ userId: input.userId, anonId: input.anonId, hasPhone: !!conversation.contactPhone });

  const imagePaths = (
    await db.select({ p: schema.messages.imagePath }).from(schema.messages).where(and(eq(schema.messages.conversationId, conversation.id), sql`${schema.messages.imagePath} is not null`))
  ).map((r) => r.p!);
  if (input.imagePath) imagePaths.push(input.imagePath);

  await db.insert(schema.messages).values({ conversationId: conversation.id, role: "user", content: text || "Find products like this photo.", imagePath: input.imagePath ?? null });

  const history = (
    await db.select().from(schema.messages).where(eq(schema.messages.conversationId, conversation.id)).orderBy(desc(schema.messages.createdAt)).limit(HISTORY_MESSAGES)
  ).reverse();
  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt({ signedIn: !!input.userId, channel: input.channel ?? "app" }) }, ...toChatMessages(history)];
  // Vision models also get the newest photo itself.
  if (input.imagePath && env().AI_MODE === "openrouter") {
    const lastUser = messages.at(-1);
    if (lastUser?.role === "user") lastUser.imageUrl = await getStorage().signedUrl("search-images", input.imagePath, 600);
  }

  const llm = getLlm();
  const tools = toolSpecs({ signedIn: !!input.userId });
  const sources: Source[] = [];
  let webTools = env().AI_WEB_TOOLS;
  let kbSearched = false;
  let kbMatched = false;
  let handedOff = false;
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let final: string | null = null;

  const addSource = (s: Source) => {
    if (!sources.some((x) => x.url === s.url)) sources.push(s);
  };

  for (let round = 0; round <= MAX_TOOL_ROUNDS && final === null; round++) {
    const started = Date.now();
    let res: ChatResponse;
    try {
      // Last round: no tools, so the model has to answer.
      res = await llm.chat({ messages, tools: round < MAX_TOOL_ROUNDS ? tools : undefined, webTools });
    } catch (err) {
      await recordAiUsage({ conversationId: conversation.id, feature: "chat", model: env().OPENROUTER_MODEL_AGENT, usage: { tokensIn: 0, tokensOut: 0, costUsd: 0 }, latencyMs: Date.now() - started, success: false, error: (err as Error).message });
      if (webTools && err instanceof LlmError && err.status && err.status < 500) {
        logger.warn({ err: err.message }, "web tools unavailable, retrying without them");
        webTools = false; // beta feature: fall back gracefully
        round--;
        continue;
      }
      logger.error({ err: (err as Error).message }, "assistant model call failed");
      final = "Sorry, I'm having trouble answering right now. Please try again in a moment, or ask for a person and our team will help.";
      break;
    }
    await recordAiUsage({ conversationId: conversation.id, feature: "chat", model: res.model, usage: res.usage, latencyMs: Date.now() - started, success: true });
    tokensIn += res.usage.tokensIn;
    tokensOut += res.usage.tokensOut;
    costUsd += res.usage.costUsd;
    for (const c of res.citations) addSource({ kind: "web", title: c.title ?? new URL(c.url).hostname, url: c.url });

    if (!res.toolCalls.length) {
      final = res.content?.trim() || "Sorry, I didn't get that. Could you say it another way?";
      break;
    }
    messages.push({ role: "assistant", content: res.content, toolCalls: res.toolCalls });
    await db.insert(schema.messages).values({ conversationId: conversation.id, role: "assistant", content: res.content, toolCalls: res.toolCalls });
    for (const call of res.toolCalls) {
      let result: ToolResult;
      try {
        result = await runTool(call.name, call.arguments, { userId: input.userId, conversationId: conversation.id, imagePaths });
      } catch (err) {
        logger.error({ tool: call.name, err: (err as Error).message }, "assistant tool failed");
        result = { summary: "That didn't work because of a problem on our side.", error: "TOOL_FAILED" };
      }
      if (call.name === "search_knowledge_base") {
        kbSearched = true;
        kbMatched ||= !!result.kbMatched;
      }
      if (call.name === "create_support_ticket" && !result.error) handedOff = true;
      for (const s of result.sources ?? []) addSource(s);
      const content = JSON.stringify({ summary: result.summary, data: result.data, error: result.error });
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content });
      await db.insert(schema.messages).values({ conversationId: conversation.id, role: "tool", content, toolName: call.name, toolCallId: call.id });
    }
  }
  final ??= "Sorry, I couldn't finish that. Please try again or ask for a person.";

  // A factual question the KB couldn't answer (and the web didn't either) is a knowledge gap.
  if (kbSearched && !kbMatched && !sources.some((s) => s.kind === "web") && text) await recordKnowledgeGap(text, topicOf(text));

  const [saved] = await db
    .insert(schema.messages)
    .values({ conversationId: conversation.id, role: "assistant", content: final, sources: sources.length ? sources : null })
    .returning({ id: schema.messages.id });
  await db
    .update(schema.conversations)
    .set({
      tokensIn: sql`${schema.conversations.tokensIn} + ${tokensIn}`,
      tokensOut: sql`${schema.conversations.tokensOut} + ${tokensOut}`,
      costUsdMicro: sql`${schema.conversations.costUsdMicro} + ${usdToMicro(costUsd)}`,
      lastMessageAt: new Date(),
    })
    .where(eq(schema.conversations.id, conversation.id));

  return { conversationId: conversation.id, messageId: saved!.id, content: final, sources, handedOff };
}

/** Visible messages of a conversation (user and final assistant answers) for the chat UI. */
export async function conversationMessages(conversationId: string, who: { userId: string | null; anonId: string | null }) {
  const [c] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId));
  const owns = c && ((who.userId && c.userId === who.userId) || (!c.userId && who.anonId && c.anonId === who.anonId));
  if (!owns) return null;
  const rows = await db
    .select({ id: schema.messages.id, role: schema.messages.role, content: schema.messages.content, sources: schema.messages.sources, imagePath: schema.messages.imagePath, toolCalls: schema.messages.toolCalls, rating: schema.assistantFeedback.rating })
    .from(schema.messages)
    .leftJoin(schema.assistantFeedback, eq(schema.assistantFeedback.messageId, schema.messages.id))
    .where(eq(schema.messages.conversationId, conversationId))
    .orderBy(asc(schema.messages.createdAt));
  return rows
    .filter((m) => m.role === "user" || (m.role === "assistant" && !m.toolCalls && m.content))
    .map((m) => ({ id: m.id, role: m.role as "user" | "assistant", content: m.content ?? "", sources: (m.sources as Source[] | null) ?? [], hasPhoto: !!m.imagePath, rating: m.rating ?? null }));
}

/** Thumbs up/down on an answer (one rating per message; changing it replaces the old one). */
export async function rateMessage(messageId: string, rating: 1 | -1, comment: string | null, who: { userId: string | null; anonId: string | null }) {
  const [row] = await db
    .select({ m: schema.messages, c: schema.conversations })
    .from(schema.messages)
    .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
    .where(eq(schema.messages.id, messageId));
  const owns = row && ((who.userId && row.c.userId === who.userId) || (!row.c.userId && who.anonId && row.c.anonId === who.anonId));
  if (!row || !owns || row.m.role !== "assistant") throw new ConversationNotFoundError("Message not found");
  await db
    .insert(schema.assistantFeedback)
    .values({ messageId, userId: who.userId, rating, comment: comment?.slice(0, 1000) || null })
    .onConflictDoUpdate({ target: schema.assistantFeedback.messageId, set: { rating, comment: comment?.slice(0, 1000) || null, createdAt: new Date() } });
}

/** Guest shares a WhatsApp number to unlock a higher daily limit. */
export async function setConversationPhone(conversationId: string, anonId: string, phoneE164: string) {
  const rows = await db
    .update(schema.conversations)
    .set({ contactPhone: phoneE164 })
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.anonId, anonId)))
    .returning({ id: schema.conversations.id });
  if (!rows.length) throw new ConversationNotFoundError("Conversation not found");
}
