/**
 * Re-chunks and re-embeds every published knowledge-base article with the configured embedding
 * model. Run after changing AI_MODE or OPENROUTER_EMBEDDING_MODEL:  pnpm kb:reindex
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { mockEmbedding } from "../lib/ai/mock";
import { OpenRouterClient } from "../lib/ai/openrouter";
import * as schema from "../lib/db/schema";
import { chunkMarkdown } from "../lib/kb/chunk";

async function main() {
  const client = postgres(process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", { max: 1, prepare: false });
  const db = drizzle(client, { schema });
  const live = process.env.AI_MODE === "openrouter";
  if (live && !process.env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is required when AI_MODE=openrouter");
  const llm = live
    ? new OpenRouterClient({
        apiKey: process.env.OPENROUTER_API_KEY!,
        baseUrl: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
        model: "",
        fallbacks: [],
        embeddingModel: process.env.OPENROUTER_EMBEDDING_MODEL ?? "openai/text-embedding-3-small",
        embeddingDimensions: schema.EMBEDDING_DIMENSIONS,
      })
    : null;
  const articles = await db.select().from(schema.knowledgeArticles).where(eq(schema.knowledgeArticles.status, "published"));
  let total = 0;
  for (const a of articles) {
    const chunks = chunkMarkdown(a.title, a.body);
    const vectors = llm ? (await llm.embed(chunks)).vectors : chunks.map((c) => mockEmbedding(c, schema.EMBEDDING_DIMENSIONS));
    await db.transaction(async (tx) => {
      await tx.delete(schema.knowledgeChunks).where(eq(schema.knowledgeChunks.articleId, a.id));
      await tx.insert(schema.knowledgeChunks).values(chunks.map((content, i) => ({ articleId: a.id, chunkIndex: i, content, embedding: vectors[i]! })));
    });
    total += chunks.length;
  }
  console.log(`Re-indexed ${articles.length} articles (${total} chunks) with ${live ? process.env.OPENROUTER_EMBEDDING_MODEL ?? "openai/text-embedding-3-small" : "mock embeddings"}.`);
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
