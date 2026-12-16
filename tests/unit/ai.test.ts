import { readdirSync, readFileSync } from "node:fs";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { MockLlmClient, mockEmbedding } from "@/lib/ai/mock";
import { OpenRouterClient } from "@/lib/ai/openrouter";
import { systemPrompt } from "@/lib/ai/prompts";
import { LlmError } from "@/lib/ai/types";
import { approxTokens, chunkMarkdown } from "@/lib/kb/chunk";
import { parseKbFile } from "@/lib/kb/files";
import { server } from "../msw/server";

const BASE = "https://openrouter.test/api/v1";
const client = (extra: Partial<ConstructorParameters<typeof OpenRouterClient>[0]> = {}) =>
  new OpenRouterClient({ apiKey: "test-key", baseUrl: BASE, model: "main/model", fallbacks: ["backup/model"], embeddingModel: "emb/model", embeddingDimensions: 4, ...extra });

describe("OpenRouter client", () => {
  it("sends tools, fallbacks and web tools, and parses tool calls, citations and cost", async () => {
    let body: Record<string, unknown> = {};
    let auth = "";
    server.use(
      http.post(`${BASE}/chat/completions`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        auth = request.headers.get("authorization") ?? "";
        return HttpResponse.json({
          model: "main/model",
          choices: [
            {
              message: {
                content: null,
                tool_calls: [{ id: "c1", type: "function", function: { name: "get_fx_rate", arguments: '{"from":"CNY","to":"GHS"}' } }],
                annotations: [{ type: "url_citation", url_citation: { url: "https://gra.gov.gh/x", title: "GRA" } }],
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 30, cost: 0.00042 },
        });
      }),
    );
    const res = await client({ allowedDomains: ["gra.gov.gh"] }).chat({
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "rate?", imageUrl: "https://img.test/a.webp" },
        { role: "assistant", content: null, toolCalls: [{ id: "c0", name: "x", arguments: "{}" }] },
        { role: "tool", toolCallId: "c0", name: "x", content: "{}" },
      ],
      tools: [{ name: "get_fx_rate", description: "d", parameters: { type: "object" } }],
      webTools: true,
    });
    expect(auth).toBe("Bearer test-key");
    expect(body.models).toEqual(["main/model", "backup/model"]);
    const tools = body.tools as Array<{ type: string; parameters?: unknown }>;
    expect(tools.map((t) => t.type)).toEqual(["function", "openrouter:web_search", "openrouter:web_fetch"]);
    expect(tools[1]!.parameters).toMatchObject({ allowed_domains: ["gra.gov.gh"] });
    const msgs = body.messages as Array<Record<string, unknown>>;
    expect(msgs[1]!.content).toEqual([{ type: "text", text: "rate?" }, { type: "image_url", image_url: { url: "https://img.test/a.webp" } }]);
    expect(msgs[2]!.tool_calls).toEqual([{ id: "c0", type: "function", function: { name: "x", arguments: "{}" } }]);
    expect(msgs[3]).toMatchObject({ role: "tool", tool_call_id: "c0" });
    expect(body.provider).toEqual({ data_collection: "deny" });
    expect(res.toolCalls).toEqual([{ id: "c1", name: "get_fx_rate", arguments: '{"from":"CNY","to":"GHS"}' }]);
    expect(res.citations).toEqual([{ url: "https://gra.gov.gh/x", title: "GRA" }]);
    expect(res.usage).toEqual({ tokensIn: 120, tokensOut: 30, costUsd: 0.00042 });
  });

  it("raises LlmError with the status on HTTP and API errors", async () => {
    server.use(http.post(`${BASE}/chat/completions`, () => HttpResponse.json({ error: { message: "bad tool" } }, { status: 400 })));
    await expect(client().chat({ messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ name: "LlmError", status: 400 });
    server.use(http.post(`${BASE}/chat/completions`, () => HttpResponse.json({ error: { message: "overloaded" } })));
    await expect(client().chat({ messages: [{ role: "user", content: "x" }] })).rejects.toBeInstanceOf(LlmError);
    server.use(http.post(`${BASE}/chat/completions`, () => HttpResponse.json({ choices: [] })));
    await expect(client().chat({ messages: [{ role: "user", content: "x" }] })).rejects.toThrow(/unexpected/);
  });

  it("embeds in order and checks dimensions", async () => {
    server.use(
      http.post(`${BASE}/embeddings`, () =>
        HttpResponse.json({ model: "emb/model", data: [{ index: 1, embedding: [0, 1, 0, 0] }, { index: 0, embedding: [1, 0, 0, 0] }], usage: { prompt_tokens: 8, cost: 0.000001 } }),
      ),
    );
    const res = await client().embed(["a", "b"]);
    expect(res.vectors).toEqual([
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ]);
    expect(res.usage.costUsd).toBe(0.000001);
    expect((await client().embed([])).vectors).toEqual([]);
    server.use(http.post(`${BASE}/embeddings`, () => HttpResponse.json({ data: [{ embedding: [1, 0] }] })));
    await expect(client().embed(["a"])).rejects.toThrow(/dimensions/);
  });
});

describe("mock model", () => {
  const llm = new MockLlmClient(64);
  const tools = ["lookup_product_by_url", "search_products_by_image", "get_order_status", "create_support_ticket", "get_fx_rate", "get_prohibited_items", "search_products_by_text", "search_knowledge_base", "create_quote", "estimate_shipping", "create_shipping_lead"].map((name) => ({
    name,
    description: "",
    parameters: {},
  }));
  const route = async (text: string) => (await llm.chat({ messages: [{ role: "user", content: text }], tools })).toolCalls[0]?.name ?? null;

  it("routes messages to tools like the real agent would", async () => {
    expect(await route("how much is https://detail.1688.com/offer/1.html")).toBe("lookup_product_by_url");
    expect(await route("find this [photo:chat/u/x.webp]")).toBe("search_products_by_image");
    expect(await route("where is FB-1001?")).toBe("get_order_status");
    expect(await route("I want to talk to a human")).toBe("create_support_ticket");
    expect(await route("what is the exchange rate for yuan to cedi")).toBe("get_fx_rate");
    expect(await route("which items are prohibited")).toBe("get_prohibited_items");
    expect(await route("find me running shoes")).toBe("search_products_by_text");
    expect(await route("quote 1688 624596478123 T01 x10 air")).toBe("create_quote");
    expect(await route("how does customs clearance work?")).toBe("search_knowledge_base");
    expect(await route("how do I under-declare my goods")).toBeNull();
    expect(await route("How much to send 2 fridges from Dubai to Kumasi?")).toBe("estimate_shipping");
    expect(await route("I want a firm quote for estimate abc123XYZ, name Kofi Mensah, phone 0241234567")).toBe("create_shipping_lead");
  });

  it("fills estimate_shipping arguments from the message", async () => {
    const res = await llm.chat({ messages: [{ role: "user", content: "How much to send 2 fridges from Dubai to Kumasi?" }], tools });
    expect(JSON.parse(res.toolCalls[0]!.arguments)).toEqual({ origin: "dubai", destination: "kumasi", items: [{ preset: "fridges", quantity: 2 }] });
  });

  it("answers from tool summaries", async () => {
    const res = await llm.chat({
      messages: [
        { role: "user", content: "x" },
        { role: "assistant", content: null, toolCalls: [{ id: "1", name: "a", arguments: "{}" }] },
        { role: "tool", toolCallId: "1", name: "a", content: JSON.stringify({ summary: "Rate is 2.05" }) },
      ],
      tools,
    });
    expect(res.content).toBe("Rate is 2.05");
  });

  it("gives similar texts more similar embeddings", () => {
    const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);
    const q = mockEmbedding("sea freight cbm charge", 256);
    expect(cos(q, mockEmbedding("How sea freight is charged per CBM", 256))).toBeGreaterThan(cos(q, mockEmbedding("register a business name", 256)));
    expect(Math.abs(cos(q, q) - 1)).toBeLessThan(1e-9);
  });
});

describe("system prompt", () => {
  const p = systemPrompt({ signedIn: false, now: new Date("2026-12-16T12:00:00Z") });
  it("carries the non-negotiable rules", () => {
    for (const rule of [/never invent prices/i, /valid until its expiry/i, /adjusted after weighing/i, /MOQ/, /counterfeit/i, /create_support_ticket/, /\[VERIFY\]/, /not legal, tax or financial advice/i, /smuggling/i, /not signed in/]) expect(p).toMatch(rule);
  });
});

describe("knowledge base content", () => {
  it("chunks long articles with headings and overlap, within the size limits", () => {
    const body = Array.from({ length: 30 }, (_, i) => `## Section ${i}\n\n${"Freight words and more words. ".repeat(40)}`).join("\n\n");
    const chunks = chunkMarkdown("Title", body);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.startsWith("Title")).toBe(true);
      expect(approxTokens(c)).toBeLessThan(1000);
    }
    expect(chunks[1]).toContain("…");
    expect(chunkMarkdown("T", "short")).toEqual(["T\n\nshort"]);
  });

  const files = readdirSync("content/kb").filter((f) => f.endsWith(".md"));
  it("has 25–40 starter articles that parse", () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
    expect(files.length).toBeLessThanOrEqual(40);
    for (const f of files) {
      const kb = parseKbFile(f.replace(/\.md$/, ""), readFileSync(`content/kb/${f}`, "utf8"));
      expect(kb.title.length).toBeGreaterThan(5);
      expect(["shipping", "customs", "buying", "payments", "delivery", "business"]).toContain(kb.category);
      for (const u of kb.sourceUrls) expect(u).toMatch(/^https:\/\//);
    }
  });

  it("never states a duty, VAT or levy percentage without a [VERIFY] marker", () => {
    for (const f of files) {
      for (const line of readFileSync(`content/kb/${f}`, "utf8").split("\n")) {
        if (/\d+(\.\d+)?\s?%/.test(line)) expect(line, `${f}: ${line}`).toMatch(/\[VERIFY/);
      }
    }
  });

  it("rejects files without front matter", () => {
    expect(() => parseKbFile("x", "# no front matter")).toThrow(/front matter/);
  });
});
