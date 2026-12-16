import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export async function listPublishedArticles() {
  return db
    .select({ slug: schema.knowledgeArticles.slug, title: schema.knowledgeArticles.title, category: schema.knowledgeArticles.category })
    .from(schema.knowledgeArticles)
    .where(eq(schema.knowledgeArticles.status, "published"))
    .orderBy(asc(schema.knowledgeArticles.category), asc(schema.knowledgeArticles.title));
}

export async function getPublishedArticle(slug: string) {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return null;
  const [a] = await db.select().from(schema.knowledgeArticles).where(and(eq(schema.knowledgeArticles.slug, slug), eq(schema.knowledgeArticles.status, "published")));
  return a ?? null;
}
