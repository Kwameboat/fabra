/** Title/search translation: one model call for the missing texts, cached forever, originals on failure. */
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import type { ChatRequest, LlmClient } from "@/lib/ai/types";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.AI_MODE = "openrouter";
  process.env.OPENROUTER_API_KEY = "test";
}

describe.skipIf(!url)("translateTexts", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { setLlmForTests } = await import("@/lib/ai/client");
  const { translateTexts } = await import("@/lib/ai/translate");
  const requests: ChatRequest[] = [];
  let answer = "";
  const fake: LlmClient = {
    name: "fake",
    async chat(req) {
      requests.push(req);
      return { content: answer, toolCalls: [], citations: [], usage: { tokensIn: 10, tokensOut: 10, costUsd: 0.00001 }, model: "fake-model" };
    },
    async embed() {
      throw new Error("unused");
    },
  };
  setLlmForTests(fake);
  const texts = ["测试无线耳机 X1", "测试保温杯"];
  afterAll(async () => {
    setLlmForTests(undefined);
    await sql`delete from public.translations_cache where source_text like '测试%'`;
    await sql`delete from public.ai_usage where model = 'fake-model'`;
    await sql.end();
  });

  it("falls back to the original text when the model answers badly, without caching", async () => {
    answer = "sorry";
    expect(await translateTexts(texts, "zh", "en")).toEqual(texts);
  });

  it("translates the missing texts in one call and caches them", async () => {
    answer = '```json\n["Wireless earbuds X1", "Thermos cup"]\n```';
    expect(await translateTexts([...texts, texts[0]!], "zh", "en")).toEqual(["Wireless earbuds X1", "Thermos cup", "Wireless earbuds X1"]);
    expect(JSON.parse((requests.at(-1)!.messages[1] as { content: string }).content)).toEqual(texts);
    const n = requests.length;
    expect(await translateTexts(texts, "zh", "en")).toEqual(["Wireless earbuds X1", "Thermos cup"]);
    expect(requests.length).toBe(n);
  });
});
