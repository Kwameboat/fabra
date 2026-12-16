import { z } from "zod";
import { BRAND } from "@/lib/brand";
import { LlmError, type ChatMessage, type ChatRequest, type ChatResponse, type EmbeddingResponse, type LlmClient, type ToolSpec, type WebCitation } from "./types";

export interface OpenRouterOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  fallbacks: string[];
  embeddingModel: string;
  embeddingDimensions: number;
  allowedDomains?: string[];
  appUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const usageSchema = z.object({ prompt_tokens: z.number().default(0), completion_tokens: z.number().default(0), cost: z.number().optional() }).loose();
const chatResponseSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.string().nullable().optional(),
            tool_calls: z.array(z.object({ id: z.string(), type: z.string().optional(), function: z.object({ name: z.string(), arguments: z.string().default("{}") }) })).optional(),
            annotations: z.array(z.object({ type: z.string(), url_citation: z.object({ url: z.string(), title: z.string().optional() }).loose().optional() }).loose()).optional(),
          })
          .loose(),
      }),
    )
    .min(1),
  usage: usageSchema.optional(),
});
const embeddingResponseSchema = z.object({
  model: z.string().optional(),
  data: z.array(z.object({ embedding: z.array(z.number()), index: z.number().optional() })),
  usage: z.object({ prompt_tokens: z.number().default(0), cost: z.number().optional() }).loose().optional(),
});

function toWire(m: ChatMessage): Record<string, unknown> {
  switch (m.role) {
    case "system":
      return { role: "system", content: m.content };
    case "user":
      return m.imageUrl
        ? { role: "user", content: [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: m.imageUrl } }] }
        : { role: "user", content: m.content };
    case "assistant":
      return {
        role: "assistant",
        content: m.content,
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: t.arguments } })) } : {}),
      };
    case "tool":
      return { role: "tool", tool_call_id: m.toolCallId, name: m.name, content: m.content };
  }
}

const toolWire = (t: ToolSpec) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } });

/** OpenRouter chat + embeddings over fetch. Fallback models go in `models` (OpenRouter routes them). */
export class OpenRouterClient implements LlmClient {
  readonly name = "openrouter";
  constructor(private readonly o: OpenRouterOptions) {}

  private async post(path: string, body: unknown): Promise<unknown> {
    const f = this.o.fetchImpl ?? fetch;
    const res = await f(`${this.o.baseUrl}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.o.apiKey}`,
        "Content-Type": "application/json",
        ...(this.o.appUrl ? { "HTTP-Referer": this.o.appUrl } : {}),
        "X-Title": BRAND.name,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 60_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new LlmError(`OpenRouter ${path} failed with ${res.status}: ${text.slice(0, 300)}`, res.status);
    }
    const json = (await res.json()) as { error?: { message?: string } };
    if (json && typeof json === "object" && "error" in json && json.error) throw new LlmError(`OpenRouter error: ${json.error.message ?? "unknown"}`);
    return json;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const model = req.model ?? this.o.model;
    const tools: unknown[] = (req.tools ?? []).map(toolWire);
    if (req.webTools) {
      const domains = this.o.allowedDomains?.length ? { allowed_domains: this.o.allowedDomains } : {};
      tools.push({ type: "openrouter:web_search", parameters: { max_results: 5, ...domains } }, { type: "openrouter:web_fetch" });
    }
    const body = {
      model,
      ...(this.o.fallbacks.length ? { models: [model, ...this.o.fallbacks] } : {}),
      messages: req.messages.map(toWire),
      ...(tools.length ? { tools } : {}),
      temperature: req.temperature ?? 0.3,
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
      usage: { include: true },
      provider: { data_collection: "deny" },
    };
    const parsed = chatResponseSchema.safeParse(await this.post("/chat/completions", body));
    if (!parsed.success) throw new LlmError("OpenRouter returned an unexpected chat response");
    const msg = parsed.data.choices[0]!.message;
    const citations: WebCitation[] = [];
    for (const a of msg.annotations ?? []) {
      if (a.type === "url_citation" && a.url_citation && !citations.some((c) => c.url === a.url_citation!.url)) {
        citations.push({ url: a.url_citation.url, title: a.url_citation.title });
      }
    }
    return {
      content: msg.content ?? null,
      toolCalls: (msg.tool_calls ?? []).map((t) => ({ id: t.id, name: t.function.name, arguments: t.function.arguments })),
      citations,
      usage: { tokensIn: parsed.data.usage?.prompt_tokens ?? 0, tokensOut: parsed.data.usage?.completion_tokens ?? 0, costUsd: parsed.data.usage?.cost ?? 0 },
      model: parsed.data.model ?? model,
    };
  }

  async embed(texts: string[]): Promise<EmbeddingResponse> {
    if (!texts.length) return { vectors: [], usage: { tokensIn: 0, tokensOut: 0, costUsd: 0 }, model: this.o.embeddingModel };
    const parsed = embeddingResponseSchema.safeParse(
      await this.post("/embeddings", { model: this.o.embeddingModel, input: texts, dimensions: this.o.embeddingDimensions, provider: { data_collection: "deny" } }),
    );
    if (!parsed.success || parsed.data.data.length !== texts.length) throw new LlmError("OpenRouter returned an unexpected embeddings response");
    const rows = [...parsed.data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const r of rows) if (r.embedding.length !== this.o.embeddingDimensions) throw new LlmError(`Embedding has ${r.embedding.length} dimensions, expected ${this.o.embeddingDimensions}`);
    return {
      vectors: rows.map((r) => r.embedding),
      usage: { tokensIn: parsed.data.usage?.prompt_tokens ?? 0, tokensOut: 0, costUsd: parsed.data.usage?.cost ?? 0 },
      model: parsed.data.model ?? this.o.embeddingModel,
    };
  }
}
