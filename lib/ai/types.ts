/** Provider-neutral chat types (OpenAI-compatible shape, as used by OpenRouter). */

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON string from the model; validated with the tool's Zod schema before use. */
  arguments: string;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string; imageUrl?: string }
  | { role: "assistant"; content: string | null; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
}

export interface WebCitation {
  url: string;
  title?: string;
}

export interface ChatRequest {
  model?: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  /** Adds OpenRouter's server-side web search/fetch tools (beta). */
  webTools?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface Usage {
  tokensIn: number;
  tokensOut: number;
  /** USD, as reported by the provider (0 when unknown). */
  costUsd: number;
}

export interface ChatResponse {
  content: string | null;
  toolCalls: ToolCall[];
  citations: WebCitation[];
  usage: Usage;
  model: string;
}

export interface EmbeddingResponse {
  vectors: number[][];
  usage: Usage;
  model: string;
}

export interface LlmClient {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
  embed(texts: string[]): Promise<EmbeddingResponse>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LlmError";
  }
}
