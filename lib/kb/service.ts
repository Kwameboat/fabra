import "server-only";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { getLlm } from "@/lib/ai/client";
import { recordAiUsage } from "@/lib/ai/usage";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { chunkMarkdown } from "./chunk";

export type Article = typeof schema.knowledgeArticles.$inferSelect;

export interface KbHit {
  articleId: string;
  slug: string;
  title: string;
  category: string;
  content: string;
  lastReviewedAt: Date | null;
  needsReview: boolean;
  sourceUrls: string[];
  /** Cosine similarity of the vector match (0 when only the full-text search found it). */
  similarity: number;
  score: number;
}

/** A vector match at least this similar, or any full-text match, counts as a good KB match. */
export const GOOD_MATCH_SIMILARITY = 0.35;

const vectorLiteral = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

/** Re-chunks and re-embeds one article (published only; others are just cleared). */
export async function reindexArticle(articleId: string): Promise<number> {
  const [a] = await db.select().from(schema.knowledgeArticles).where(eq(schema.knowledgeArticles.id, articleId));
  await db.delete(schema.knowledgeChunks).where(eq(schema.knowledgeChunks.articleId, articleId));
  if (!a || a.status !== "published") return 0;
  const chunks = chunkMarkdown(a.title, a.body);
  const started = Date.now();
  const llm = getLlm();
  const { vectors, usage, model } = await llm.embed(chunks);
  await recordAiUsage({ feature: "kb_embed", model, usage, latencyMs: Date.now() - started, success: true });
  await db.insert(schema.knowledgeChunks).values(chunks.map((content, i) => ({ articleId, chunkIndex: i, content, embedding: vectors[i]! })));
  return chunks.length;
}

/** Re-embeds every published article (after changing the embedding model). */
export async function reindexAll(): Promise<{ articles: number; chunks: number }> {
  const rows = await db.select({ id: schema.knowledgeArticles.id }).from(schema.knowledgeArticles).where(eq(schema.knowledgeArticles.status, "published"));
  let chunks = 0;
  for (const r of rows) chunks += await reindexArticle(r.id);
  return { articles: rows.length, chunks };
}

/**
 * Hybrid retrieval: top vector matches (cosine) and top full-text matches are merged with
 * reciprocal-rank fusion; the best `limit` chunks from published articles are returned.
 */
export async function searchKnowledge(query: string, opts: { category?: string; limit?: number } = {}): Promise<KbHit[]> {
  const limit = opts.limit ?? 6;
  const q = query.trim().slice(0, 500);
  if (!q) return [];
  const started = Date.now();
  const { vectors, usage, model } = await getLlm().embed([q]);
  await recordAiUsage({ feature: "kb_search", model, usage, latencyMs: Date.now() - started, success: true });
  const vec = vectorLiteral(vectors[0]!);
  const category = opts.category ? sql`and a.category = ${opts.category}` : sql``;
  const rows = await db.execute<{
    article_id: string;
    slug: string;
    title: string;
    category: string;
    content: string;
    last_reviewed_at: Date | null;
    needs_review: boolean;
    source_urls: string[];
    similarity: number | null;
    score: number;
  }>(sql`
    with v as (
      select c.id, 1 - (c.embedding OPERATOR(extensions.<=>) ${vec}::extensions.vector) as similarity,
             row_number() over (order by c.embedding OPERATOR(extensions.<=>) ${vec}::extensions.vector) as r
      from knowledge_chunks c join knowledge_articles a on a.id = c.article_id
      where a.status = 'published' and c.embedding is not null ${category}
      order by c.embedding OPERATOR(extensions.<=>) ${vec}::extensions.vector
      limit 20
    ),
    f as (
      select c.id, row_number() over (order by ts_rank(c.tsv, websearch_to_tsquery('english', ${q})) desc) as r
      from knowledge_chunks c join knowledge_articles a on a.id = c.article_id
      where a.status = 'published' and c.tsv @@ websearch_to_tsquery('english', ${q}) ${category}
      limit 20
    ),
    fused as (
      select coalesce(v.id, f.id) as id, v.similarity,
             coalesce(1.0 / (60 + v.r), 0) + coalesce(1.0 / (60 + f.r), 0) as score,
             f.id is not null as text_hit
      from v full outer join f on f.id = v.id
    )
    select c.article_id, a.slug, a.title, a.category, c.content, a.last_reviewed_at, a.needs_review, a.source_urls,
           case when fused.text_hit then greatest(coalesce(fused.similarity, 0), ${GOOD_MATCH_SIMILARITY}) else coalesce(fused.similarity, 0) end as similarity,
           fused.score
    from fused join knowledge_chunks c on c.id = fused.id join knowledge_articles a on a.id = c.article_id
    order by fused.score desc
    limit ${limit}
  `);
  return rows.map((r) => ({
    articleId: r.article_id,
    slug: r.slug,
    title: r.title,
    category: r.category,
    content: r.content,
    lastReviewedAt: r.last_reviewed_at ? new Date(r.last_reviewed_at) : null,
    needsReview: r.needs_review,
    sourceUrls: r.source_urls ?? [],
    similarity: Number(r.similarity ?? 0),
    score: Number(r.score),
  }));
}

/** Records a question the knowledge base couldn't answer well (grouped by normalised text). */
export async function recordKnowledgeGap(question: string, topic: string | null) {
  const q = question.trim().replace(/\s+/g, " ").slice(0, 500);
  if (q.length < 6) return;
  const [existing] = await db
    .select()
    .from(schema.knowledgeGaps)
    .where(and(sql`lower(${schema.knowledgeGaps.question}) = lower(${q})`, eq(schema.knowledgeGaps.status, "open")));
  if (existing) {
    await db.update(schema.knowledgeGaps).set({ count: existing.count + 1, lastSeenAt: new Date() }).where(eq(schema.knowledgeGaps.id, existing.id));
  } else {
    await db.insert(schema.knowledgeGaps).values({ question: q, topic });
  }
  logger.info({ topic }, "knowledge gap recorded");
}

/** Published articles whose review date has passed. */
export async function articlesDueForReview(today = new Date()) {
  return db
    .select()
    .from(schema.knowledgeArticles)
    .where(lte(schema.knowledgeArticles.reviewBy, today.toISOString().slice(0, 10)))
    .orderBy(asc(schema.knowledgeArticles.reviewBy));
}
