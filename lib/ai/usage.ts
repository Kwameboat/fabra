import "server-only";
import { gte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Usage } from "./types";

export const usdToMicro = (usd: number) => Math.round(usd * 1_000_000);

export async function recordAiUsage(input: { conversationId?: string | null; feature: string; model: string; usage: Usage; latencyMs: number; success: boolean; error?: string }) {
  await db.insert(schema.aiUsage).values({
    conversationId: input.conversationId ?? null,
    feature: input.feature,
    model: input.model,
    tokensIn: input.usage.tokensIn,
    tokensOut: input.usage.tokensOut,
    costUsdMicro: usdToMicro(input.usage.costUsd),
    latencyMs: input.latencyMs,
    success: input.success,
    error: input.error?.slice(0, 500),
  });
}

/** AI spend since midnight UTC, in USD. */
export async function spendTodayUsd(now = new Date()): Promise<number> {
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [row] = await db
    .select({ micro: sql<string>`coalesce(sum(${schema.aiUsage.costUsdMicro}), 0)` })
    .from(schema.aiUsage)
    .where(gte(schema.aiUsage.createdAt, midnight));
  return Number(row?.micro ?? 0) / 1_000_000;
}
