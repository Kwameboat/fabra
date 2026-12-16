import "server-only";
import { EMBEDDING_DIMENSIONS } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { MockLlmClient } from "./mock";
import { OpenRouterClient } from "./openrouter";
import type { LlmClient } from "./types";

let client: LlmClient | undefined;

/** The configured model client: OpenRouter in production, the offline mock otherwise. */
export function getLlm(): LlmClient {
  if (!client) {
    const e = env();
    client =
      e.AI_MODE === "openrouter"
        ? new OpenRouterClient({
            apiKey: e.OPENROUTER_API_KEY,
            baseUrl: e.OPENROUTER_BASE_URL,
            model: e.OPENROUTER_MODEL_AGENT,
            fallbacks: e.OPENROUTER_MODEL_FALLBACKS.split(",").map((s) => s.trim()).filter(Boolean),
            embeddingModel: e.OPENROUTER_EMBEDDING_MODEL,
            embeddingDimensions: EMBEDDING_DIMENSIONS,
            allowedDomains: e.AI_WEB_ALLOWED_DOMAINS.split(",").map((s) => s.trim()).filter(Boolean),
            appUrl: e.APP_URL,
          })
        : new MockLlmClient(EMBEDDING_DIMENSIONS);
  }
  return client;
}

/** For tests. */
export function setLlmForTests(c: LlmClient | undefined) {
  client = c;
}
