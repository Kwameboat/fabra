import { createHash } from "node:crypto";
import type { ChatMessage, ChatRequest, ChatResponse, EmbeddingResponse, LlmClient, ToolCall } from "./types";

const STOP = new Set("a an and are as at be by can do does for from get have how i in is it me my of on or our so the this to what when where which who why will with you your".split(" "));

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(ing|es|s)$/, ""));
}

/** Deterministic bag-of-words vector (hashed features, L2-normalised): similar words → similar vectors. */
export function mockEmbedding(text: string, dims: number): number[] {
  const v = new Array<number>(dims).fill(0);
  for (const t of tokens(text)) {
    const h = createHash("sha1").update(t).digest();
    v[h.readUInt32BE(0) % dims]! += 1;
    v[h.readUInt32BE(4) % dims]! += h[8]! & 1 ? 0.5 : -0.5;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

const estimate = (s: string) => Math.ceil(s.length / 4);

/**
 * Offline stand-in for the model, used in dev and tests (AI_MODE=mock). It routes the last
 * message to a tool with simple rules, then answers from the tool results' `summary` fields,
 * so the full agent loop (tool calls, storage, sources, limits) runs without a network.
 */
export class MockLlmClient implements LlmClient {
  readonly name = "mock";
  constructor(private readonly dims: number) {}

  async embed(texts: string[]): Promise<EmbeddingResponse> {
    return { vectors: texts.map((t) => mockEmbedding(t, this.dims)), usage: { tokensIn: texts.reduce((s, t) => s + estimate(t), 0), tokensOut: 0, costUsd: 0 }, model: "mock-embedding" };
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const tokensIn = req.messages.reduce((s, m) => s + estimate("content" in m && m.content ? m.content : ""), 0);
    const done = (content: string | null, toolCalls: ToolCall[] = []): ChatResponse => ({
      content,
      toolCalls,
      citations: [],
      usage: { tokensIn, tokensOut: estimate(content ?? JSON.stringify(toolCalls)), costUsd: 0 },
      model: "mock",
    });
    const last = req.messages.at(-1);
    if (!last) return done("Hello! How can I help?");

    // System-only prompt (e.g. drafting a KB article).
    if (last.role === "user" && !req.tools?.length) return done(mockDraft(last.content));

    if (last.role === "tool") {
      const results: ChatMessage[] = [];
      for (let i = req.messages.length - 1; i >= 0 && req.messages[i]!.role === "tool"; i--) results.unshift(req.messages[i]!);
      const parts = results.map((r) => {
        try {
          const data = JSON.parse((r as { content: string }).content) as { summary?: string; error?: string };
          return data.summary ?? data.error ?? "Done.";
        } catch {
          return "Done.";
        }
      });
      return done(parts.join("\n\n"));
    }
    if (last.role !== "user") return done("How else can I help?");

    const text = last.content;
    const lower = text.toLowerCase();
    const has = (name: string) => req.tools?.some((t) => t.name === name);
    const call = (name: string, args: Record<string, unknown>) => done(null, [{ id: `call_${createHash("sha1").update(text + name).digest("hex").slice(0, 12)}`, name, arguments: JSON.stringify(args) }]);

    if (/smuggl|under-?declar|evade (duty|customs)|avoid (duty|customs)|fake|counterfeit|replica/.test(lower)) {
      return done("I can't help with that. Under-declaring goods, avoiding duty or buying counterfeit items is illegal and can get your goods seized. I can explain the legal way to clear goods and estimate the real duty instead.");
    }
    const url = text.match(/https?:\/\/\S+/)?.[0];
    if (url && has("lookup_product_by_url")) return call("lookup_product_by_url", { url });
    const image = text.match(/\[photo:([\w./-]+)\]/)?.[1];
    if (image && has("search_products_by_image")) return call("search_products_by_image", { imageId: image });
    const quote = text.match(/quote\s+(\S+)\s+(\S+)\s+(\S+)\s+x?(\d+)\s+(air|sea)/i);
    if (quote && has("create_quote")) return call("create_quote", { platform: quote[1], productId: quote[2], skuId: quote[3], quantity: Number(quote[4]), shippingMethod: quote[5]!.toLowerCase() });
    const order = text.match(/\bFB-?(\d{3,})\b/i);
    if (order && has("get_order_status")) return call("get_order_status", { orderNumber: `FB-${order[1]}` });
    if (/\b(human|person|agent|complain|refund|dispute|angry|useless)\b/.test(lower) && has("create_support_ticket")) return call("create_support_ticket", { summary: text.slice(0, 300) });
    const ship = lower.match(/(?:send|ship|shipping|move)\s+(?:(\d+)\s+)?(.+?)\s+from\s+([a-z ]+?)(?:\s+to\s+([a-z ]+?))?[?.!]*$/);
    if (ship && has("estimate_shipping")) {
      const item = ship[2]!.replace(/^(a|an|my|some|the)\s+/, "").trim();
      return call("estimate_shipping", { origin: ship[3]!.trim(), destination: ship[4]?.trim(), items: [{ preset: item, quantity: Number(ship[1] ?? 1) }] });
    }
    const lead = text.match(/firm quote.*estimate\s+([\w-]{6,32}).*name\s+([a-z ]+?)(?:,|\s+phone|\s*$)(?:.*?phone\s+(\+?[\d ]{9,16}))?/i);
    if (lead && has("create_shipping_lead")) return call("create_shipping_lead", { estimateId: lead[1], contactName: lead[2]!.trim(), whatsappPhone: lead[3]?.trim() });
    if (/exchange rate|rate (for|of)|cedi.*(yuan|dollar)|(yuan|dollar|usd|cny).*cedi/.test(lower) && has("get_fx_rate")) return call("get_fx_rate", { from: /dollar|usd/.test(lower) ? "USD" : "CNY", to: "GHS" });
    if (/prohibited|banned|not allowed|can i (ship|import)|restricted/.test(lower) && has("get_prohibited_items")) return call("get_prohibited_items", {});
    const find = lower.match(/(?:find|looking for|buy|search for)\s+(?:me\s+)?(?:a\s+|an\s+|some\s+)?(.+)/);
    if (find && has("search_products_by_text") && !/how|duty|customs|pay|supplier/.test(lower)) return call("search_products_by_text", { query: find[1]!.replace(/[?.!]+$/, "") });
    if (/^(hi|hello|hey|good (morning|afternoon|evening))\b/.test(lower)) return done("Hello! I can find products from China, quote them in cedis, track your order, and answer questions about shipping, customs and selling in Ghana. What do you need?");
    if (has("search_knowledge_base")) return call("search_knowledge_base", { query: text.slice(0, 200) });
    return done("Sorry, I can't help with that here.");
  }
}

function mockDraft(prompt: string): string {
  const q = prompt.match(/Question:\s*(.+)/)?.[1]?.trim() ?? "this topic";
  return `# ${q.replace(/\?$/, "")}\n\nDRAFT, needs review. Write a short, plain answer to "${q}" for Ghanaian customers.\n\n- Key point 1 [VERIFY]\n- Key point 2 [VERIFY]\n\nSources to check: Ghana Revenue Authority (gra.gov.gh), Ghana Shippers' Authority (shippers.org.gh).`;
}
