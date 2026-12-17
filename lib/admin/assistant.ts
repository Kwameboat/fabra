import "server-only";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getLlm } from "@/lib/ai/client";
import { recordAiUsage, spendTodayUsd } from "@/lib/ai/usage";
import { db, schema } from "@/lib/db";
import { reindexArticle } from "@/lib/kb/service";
import { AdminError } from "./orders";

// --- Conversations -------------------------------------------------------------------------

export async function listConversations(opts: { lowRated?: boolean; limit?: number } = {}) {
  const lowRated = sql`exists (select 1 from messages m join assistant_feedback f on f.message_id = m.id where m.conversation_id = ${schema.conversations.id} and f.rating = -1)`;
  return db
    .select({
      c: schema.conversations,
      phone: schema.users.phone,
      messages: sql<number>`(select count(*)::int from messages m where m.conversation_id = ${schema.conversations.id} and m.role = 'user')`,
      downs: sql<number>`(select count(*)::int from messages m join assistant_feedback f on f.message_id = m.id where m.conversation_id = ${schema.conversations.id} and f.rating = -1)`,
    })
    .from(schema.conversations)
    .leftJoin(schema.users, eq(schema.users.id, schema.conversations.userId))
    .where(opts.lowRated ? lowRated : undefined)
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(opts.limit ?? 50);
}

export async function getConversation(id: string) {
  const [row] = await db
    .select({ c: schema.conversations, phone: schema.users.phone })
    .from(schema.conversations)
    .leftJoin(schema.users, eq(schema.users.id, schema.conversations.userId))
    .where(eq(schema.conversations.id, id));
  if (!row) return null;
  const messages = await db
    .select({ m: schema.messages, rating: schema.assistantFeedback.rating, comment: schema.assistantFeedback.comment })
    .from(schema.messages)
    .leftJoin(schema.assistantFeedback, eq(schema.assistantFeedback.messageId, schema.messages.id))
    .where(eq(schema.messages.conversationId, id))
    .orderBy(asc(schema.messages.createdAt));
  const tickets = await db.select().from(schema.supportTickets).where(eq(schema.supportTickets.conversationId, id));
  return { ...row, messages, tickets };
}

/** Thumbs-down answers with the question that led to them, newest first. */
export async function lowRatedAnswers(limit = 50) {
  const rows = await db
    .select({ f: schema.assistantFeedback, m: schema.messages })
    .from(schema.assistantFeedback)
    .innerJoin(schema.messages, eq(schema.messages.id, schema.assistantFeedback.messageId))
    .where(eq(schema.assistantFeedback.rating, -1))
    .orderBy(desc(schema.assistantFeedback.createdAt))
    .limit(limit);
  return Promise.all(
    rows.map(async ({ f, m }) => {
      const [q] = await db
        .select({ content: schema.messages.content })
        .from(schema.messages)
        .where(and(eq(schema.messages.conversationId, m.conversationId), eq(schema.messages.role, "user"), lte(schema.messages.createdAt, m.createdAt)))
        .orderBy(desc(schema.messages.createdAt))
        .limit(1);
      return { feedback: f, answer: m, question: q?.content ?? "" };
    }),
  );
}

export async function assistantStats(now = new Date()) {
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [[conv], [downs], [gaps], [tickets], spend] = await Promise.all([
    db.select({ n: count() }).from(schema.conversations).where(gte(schema.conversations.lastMessageAt, midnight)),
    db.select({ n: count() }).from(schema.assistantFeedback).where(and(eq(schema.assistantFeedback.rating, -1), gte(schema.assistantFeedback.createdAt, new Date(now.getTime() - 7 * 86_400_000)))),
    db.select({ n: count() }).from(schema.knowledgeGaps).where(eq(schema.knowledgeGaps.status, "open")),
    db.select({ n: count() }).from(schema.supportTickets).where(inArray(schema.supportTickets.status, ["open", "pending"])),
    spendTodayUsd(now),
  ]);
  return { conversationsToday: conv!.n, thumbsDown7d: downs!.n, openGaps: gaps!.n, openTickets: tickets!.n, spendTodayUsd: spend };
}

// --- Knowledge gaps -------------------------------------------------------------------------

export async function listGaps() {
  return db.select().from(schema.knowledgeGaps).where(eq(schema.knowledgeGaps.status, "open")).orderBy(asc(schema.knowledgeGaps.topic), desc(schema.knowledgeGaps.count), desc(schema.knowledgeGaps.lastSeenAt));
}

export async function setGapStatus(id: string, status: "resolved" | "ignored") {
  await db.update(schema.knowledgeGaps).set({ status }).where(eq(schema.knowledgeGaps.id, id));
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "article";

/** Asks the model for a first draft answering a gap; staff review it before publishing. */
export async function draftArticleFromGap(gapId: string, userId: string): Promise<string> {
  const [gap] = await db.select().from(schema.knowledgeGaps).where(eq(schema.knowledgeGaps.id, gapId));
  if (!gap) throw new AdminError("Gap not found");
  if (gap.draftArticleId) return gap.draftArticleId;
  const started = Date.now();
  const res = await getLlm().chat({
    messages: [
      {
        role: "system",
        content:
          "You write short help articles for FaBraH, a Ghanaian app for buying from China and shipping to Ghana. Write in plain English for Ghanaian traders, in markdown with a # title, short paragraphs and steps. Never state rates, fees, duty percentages, limits or deadlines as facts: write [VERIFY] next to any figure. End with a list of official sources to check (e.g. Ghana Revenue Authority, Ghana Shippers' Authority, Bank of Ghana, Registrar of Companies).",
      },
      { role: "user", content: `Write a draft article answering this customer question.\nQuestion: ${gap.question}` },
    ],
    temperature: 0.4,
    maxTokens: 1200,
  });
  await recordAiUsage({ feature: "kb_draft", model: res.model, usage: res.usage, latencyMs: Date.now() - started, success: true });
  const body = (res.content ?? "").trim();
  const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? gap.question.replace(/\?$/, "");
  const [article] = await db
    .insert(schema.knowledgeArticles)
    .values({ slug: `${slugify(title)}-${gap.id.slice(0, 6)}`, title, body: body.replace(/^#\s+.+\n+/, ""), category: gap.topic ?? "other", status: "draft", needsReview: true })
    .returning({ id: schema.knowledgeArticles.id });
  await db.update(schema.knowledgeGaps).set({ status: "drafted", draftArticleId: article!.id }).where(eq(schema.knowledgeGaps.id, gap.id));
  await db.insert(schema.configAuditLog).values({ tableName: "knowledge_articles", recordKey: article!.id, newValue: { title, from: "gap draft" }, changedBy: userId });
  return article!.id;
}

// --- Articles -------------------------------------------------------------------------------

export const CATEGORIES = ["shipping", "customs", "buying", "payments", "delivery", "business", "other"] as const;

export const articleInput = z.object({
  id: z.string().uuid().nullish(),
  title: z.string().trim().min(4).max(200),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{3,120}$/, "Slug: lowercase letters, numbers and dashes"),
  category: z.enum(CATEGORIES),
  tags: z.string().max(300).default(""),
  sourceUrls: z.string().max(3000).default(""),
  body: z.string().trim().min(20).max(50_000),
  status: z.enum(["draft", "published"]),
  reviewBy: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .default(""),
  markReviewed: z.boolean().default(false),
});
export type ArticleInput = z.infer<typeof articleInput>;

export async function listArticles() {
  return db
    .select({
      a: schema.knowledgeArticles,
      chunks: sql<number>`(select count(*)::int from knowledge_chunks k where k.article_id = ${schema.knowledgeArticles.id})`,
    })
    .from(schema.knowledgeArticles)
    .orderBy(asc(schema.knowledgeArticles.category), asc(schema.knowledgeArticles.title));
}

export async function getArticle(id: string) {
  const [a] = await db.select().from(schema.knowledgeArticles).where(eq(schema.knowledgeArticles.id, id));
  return a ?? null;
}

/** Creates or updates an article, logs the change and re-embeds it (published articles only). */
export async function saveArticle(input: ArticleInput, userId: string): Promise<string> {
  const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const urls = list(input.sourceUrls);
  for (const u of urls) if (!/^https?:\/\/\S+$/.test(u)) throw new AdminError(`Not a link: ${u}`);
  const values = {
    title: input.title,
    slug: input.slug,
    category: input.category,
    tags: list(input.tags),
    sourceUrls: urls,
    body: input.body,
    status: input.status,
    reviewBy: input.reviewBy || null,
    updatedAt: new Date(),
    ...(input.markReviewed ? { lastReviewedAt: new Date(), needsReview: false } : {}),
  };
  if (input.markReviewed && /\[VERIFY/i.test(input.body)) throw new AdminError("Replace every [VERIFY] placeholder before marking the article reviewed.");
  const [clash] = await db.select({ id: schema.knowledgeArticles.id }).from(schema.knowledgeArticles).where(eq(schema.knowledgeArticles.slug, input.slug));
  if (clash && clash.id !== input.id) throw new AdminError("Another article already uses that slug.");

  let id = input.id ?? null;
  if (id) {
    const old = await getArticle(id);
    if (!old) throw new AdminError("Article not found");
    await db.update(schema.knowledgeArticles).set(values).where(eq(schema.knowledgeArticles.id, id));
    await db.insert(schema.configAuditLog).values({ tableName: "knowledge_articles", recordKey: id, oldValue: { title: old.title, status: old.status, reviewBy: old.reviewBy }, newValue: { title: values.title, status: values.status, reviewBy: values.reviewBy, reviewed: input.markReviewed }, changedBy: userId });
  } else {
    const [row] = await db.insert(schema.knowledgeArticles).values(values).returning({ id: schema.knowledgeArticles.id });
    id = row!.id;
    await db.insert(schema.configAuditLog).values({ tableName: "knowledge_articles", recordKey: id, newValue: { title: values.title, status: values.status }, changedBy: userId });
  }
  await reindexArticle(id);
  // An article written for a gap resolves it once published.
  if (input.status === "published") await db.update(schema.knowledgeGaps).set({ status: "resolved" }).where(and(eq(schema.knowledgeGaps.draftArticleId, id), isNotNull(schema.knowledgeGaps.draftArticleId)));
  return id;
}

// --- Support tickets ----------------------------------------------------------------------------

export async function listTickets(status?: "open" | "pending" | "resolved") {
  return db
    .select({ t: schema.supportTickets, phone: schema.users.phone, orderNumber: schema.orders.number })
    .from(schema.supportTickets)
    .leftJoin(schema.users, eq(schema.users.id, schema.supportTickets.userId))
    .leftJoin(schema.orders, eq(schema.orders.id, schema.supportTickets.orderId))
    .where(status ? eq(schema.supportTickets.status, status) : inArray(schema.supportTickets.status, ["open", "pending"]))
    .orderBy(desc(schema.supportTickets.createdAt))
    .limit(100);
}

export async function setTicketStatus(id: string, status: "open" | "pending" | "resolved", userId: string) {
  const rows = await db.update(schema.supportTickets).set({ status, assignedTo: userId, updatedAt: new Date() }).where(eq(schema.supportTickets.id, id)).returning({ id: schema.supportTickets.id });
  if (!rows.length) throw new AdminError("Ticket not found");
}
