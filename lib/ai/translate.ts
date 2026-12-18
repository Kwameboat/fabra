import "server-only";
import { createHash } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getLlm } from "./client";
import { recordAiUsage } from "./usage";

const LANG_NAMES = { en: "English", zh: "Simplified Chinese" } as const;
type Lang = keyof typeof LANG_NAMES;

const hashOf = (from: Lang, to: Lang, text: string) => createHash("sha256").update(`${from}:${to}:${text}`).digest("hex");

/**
 * Translates short texts (product titles, search words) with the fast OpenRouter model, cached
 * forever in translations_cache. With AI_MODE=mock, or if the model fails, texts come back unchanged.
 */
export async function translateTexts(texts: string[], from: Lang, to: Lang): Promise<string[]> {
  if (!texts.length) return [];
  if (env().AI_MODE === "mock") return texts;
  const hashes = texts.map((t) => hashOf(from, to, t));
  const cached = new Map(
    (await db.select({ hash: schema.translationsCache.hash, text: schema.translationsCache.translatedText }).from(schema.translationsCache).where(inArray(schema.translationsCache.hash, [...new Set(hashes)]))).map((r) => [r.hash, r.text]),
  );
  const missing = [...new Set(texts.filter((_, i) => !cached.has(hashes[i]!)))];
  if (missing.length) {
    const started = Date.now();
    const model = env().OPENROUTER_MODEL_FAST;
    try {
      const res = await getLlm().chat({
        model,
        temperature: 0,
        maxTokens: 4000,
        messages: [
          {
            role: "system",
            content: `Translate each item of the JSON array from ${LANG_NAMES[from]} to ${LANG_NAMES[to]}. These are online-shop product titles or search words: keep them short and natural, keep brand names and model numbers. Answer with only a JSON array of strings, same length and order.`,
          },
          { role: "user", content: JSON.stringify(missing) },
        ],
      });
      await recordAiUsage({ feature: "translate", model: res.model, usage: res.usage, latencyMs: Date.now() - started, success: true });
      const out = JSON.parse((res.content ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "")) as unknown;
      if (!Array.isArray(out) || out.length !== missing.length || !out.every((s) => typeof s === "string" && s.trim())) throw new Error("bad translation shape");
      const rows = missing.map((src, i) => ({ hash: hashOf(from, to, src), sourceLang: from, targetLang: to, sourceText: src, translatedText: (out[i] as string).trim(), model: res.model }));
      await db.insert(schema.translationsCache).values(rows).onConflictDoNothing();
      for (const r of rows) cached.set(r.hash, r.translatedText);
    } catch (err) {
      logger.warn({ err: String(err), count: missing.length }, "Translation failed; using the original text");
    }
  }
  return texts.map((t, i) => cached.get(hashes[i]!) ?? t);
}

/** True when the text has Chinese characters (worth translating to English). */
export const hasChinese = (s: string) => /[\u3400-\u9fff]/.test(s);
