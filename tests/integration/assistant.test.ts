/** FaBraH Assistant against a real, seeded Postgres with the offline mock model. */
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.AI_MODE = "mock";
  process.env.AI_WEB_TOOLS = "true";
  process.env.AI_DAILY_SPEND_CAP_USD = "5";
}
const U = "abababab-abab-4bab-8bab-abababababab";
const OTHER = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd";
const STAFF = "efefefef-efef-4fef-8fef-efefefefefef";

describe.skipIf(!url)("FaBraH Assistant", async () => {
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { chat, conversationMessages, rateMessage, setConversationPhone, ConversationNotFoundError } = await import("@/lib/ai/agent");
  const { ChatLimitError, CHAT_LIMITS } = await import("@/lib/ai/limits");
  const { setLlmForTests } = await import("@/lib/ai/client");
  const { MockLlmClient } = await import("@/lib/ai/mock");
  const { LlmError } = await import("@/lib/ai/types");
  const { searchKnowledge } = await import("@/lib/kb/service");
  const admin = await import("@/lib/admin/assistant");
  const { createQuote } = await import("@/lib/quotes/service");
  const { startCheckout } = await import("@/lib/orders/service");

  const anons: string[] = [];
  const anon = () => {
    const id = randomUUID();
    anons.push(id);
    return id;
  };
  const GAP_Q = "zxqv flurb gorp wibble?";

  async function cleanup() {
    const convs = (await sql`select id from public.conversations where user_id in (${U}, ${OTHER}) or anon_id in ${sql(anons.length ? anons : ["none"])}`).map((c) => c.id as string);
    if (convs.length) {
      await sql`delete from public.support_tickets where conversation_id in ${sql(convs)}`;
      await sql`delete from public.conversations where id in ${sql(convs)}`;
    }
    await sql`delete from public.knowledge_gaps where question ilike 'zxqv%' or question ilike 'test gap%'`;
    await sql`delete from public.config_audit_log where changed_by = ${STAFF}`;
    await sql`delete from public.knowledge_articles where slug like 'test-%' or title ilike 'test gap%'`;
    await sql`delete from public.ai_usage where feature = 'test_cap'`;
    const orders = (await sql`select id from public.orders where user_id in (${U}, ${OTHER})`).map((o) => o.id as string);
    if (orders.length) {
      await sql`delete from public.notifications where order_id in ${sql(orders)}`;
      await sql`delete from public.payments where order_id in ${sql(orders)}`;
      await sql`delete from public.orders where id in ${sql(orders)}`;
    }
    await sql`delete from public.quotes where user_id in (${U}, ${OTHER})`;
    await sql`delete from public.quote_requests where user_id in (${U}, ${OTHER})`;
    await sql`delete from auth.users where id in (${U}, ${OTHER}, ${STAFF})`;
  }

  beforeAll(async () => {
    await cleanup();
    // Chat rate limits persist in Postgres; reruns within a minute would hit them.
    await sql`delete from public.rate_limits where key like ${`chat:u:${U}%`} or key like ${`chat:u:${OTHER}%`} or key like 'chat:a:%'`;
    await sql`insert into auth.users (id, phone) values (${U}, '233241440001'), (${OTHER}, '233241440002'), (${STAFF}, '233241440003')`;
    await sql`update public.users set role = 'staff' where id = ${STAFF}`;
  });
  afterAll(async () => {
    setLlmForTests(undefined);
    await cleanup();
    await sql.end();
  });

  it("answers a guest's question from the knowledge base with sources, and stores the whole exchange", async () => {
    const a = anon();
    const out = await chat({ userId: null, anonId: a, text: "How is sea freight charged per CBM?" });
    expect(out.sources.some((s) => s.kind === "kb" && s.url.startsWith("/ask/kb/"))).toBe(true);
    expect(out.content.length).toBeGreaterThan(40);
    const rows = await sql`select role, tool_name from public.messages where conversation_id = ${out.conversationId} order by created_at`;
    expect(rows.map((r) => r.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(rows[2]!.tool_name).toBe("search_knowledge_base");
    const usage = await sql`select feature, success from public.ai_usage where conversation_id = ${out.conversationId}`;
    expect(usage.filter((u) => u.feature === "chat")).toHaveLength(2);
    const [conv] = await sql`select tokens_in, tokens_out, anon_id from public.conversations where id = ${out.conversationId}`;
    expect(conv!.tokens_in).toBeGreaterThan(0);
    expect(conv!.anon_id).toBe(a);

    const visible = await conversationMessages(out.conversationId, { userId: null, anonId: a });
    expect(visible!.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(await conversationMessages(out.conversationId, { userId: null, anonId: anon() })).toBeNull();
    await expect(chat({ userId: null, anonId: anon(), text: "hi", conversationId: out.conversationId })).rejects.toBeInstanceOf(ConversationNotFoundError);
  });

  it("finds knowledge with hybrid search", async () => {
    const hits = await searchKnowledge("volumetric weight divisor");
    expect(hits[0]?.slug).toBe("volumetric-weight");
    expect(await searchKnowledge("   ")).toEqual([]);
  });

  it("records questions the knowledge base can't answer as gaps, counting repeats", async () => {
    await chat({ userId: null, anonId: anon(), text: GAP_Q });
    await chat({ userId: null, anonId: anon(), text: GAP_Q });
    const [gap] = await sql`select count, status, topic from public.knowledge_gaps where question = ${GAP_Q}`;
    expect(gap).toMatchObject({ count: 2, status: "open", topic: "other" });
  });

  it("quotes products, and shows order status only to the order's owner", async () => {
    const q = await chat({ userId: U, anonId: null, text: "quote 1688 624596478123 T01 x10 air" });
    expect(q.content).toMatch(/Quote total: GH₵[\d,.]+/);
    expect(q.content).toMatch(/Valid until/);
    const [quote] = await sql`select id from public.quotes where user_id = ${U} order by created_at desc limit 1`;
    expect(q.sources.some((s) => s.url.endsWith(`/quotes/${quote!.id}`))).toBe(true);

    const [pickup] = await sql`select id from public.pickup_locations where active limit 1`;
    const { quoteId } = await createQuote({ userId: U, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: 10 }] });
    const order = await startCheckout(U, quoteId, { method: "pickup", pickupLocationId: pickup!.id });
    const mine = await chat({ userId: U, anonId: null, text: `Where is my order FB-${order.orderNumber}?` });
    expect(mine.content).toContain("Waiting for payment");
    const theirs = await chat({ userId: OTHER, anonId: null, text: `Where is my order FB-${order.orderNumber}?` });
    expect(theirs.content).toMatch(/No order FB-\d+ on this account/);
  });

  it("hands off to a person with a support ticket", async () => {
    const out = await chat({ userId: U, anonId: null, text: "I want to talk to a human about my delivery" });
    expect(out.handedOff).toBe(true);
    const [t] = await sql`select user_id, status from public.support_tickets where conversation_id = ${out.conversationId}`;
    expect(t).toMatchObject({ user_id: U, status: "open" });
    expect((await admin.listTickets()).some((r) => r.t.conversationId === out.conversationId)).toBe(true);
  });

  it("refuses illegal requests without calling tools", async () => {
    const out = await chat({ userId: null, anonId: anon(), text: "How can I under-declare my goods to pay less duty?" });
    expect(out.content).toMatch(/can't help/i);
    expect((await sql`select 1 from public.messages where conversation_id = ${out.conversationId} and role = 'tool'`).length).toBe(0);
  });

  it("stores one rating per answer, owned by the asker", async () => {
    const a = anon();
    const out = await chat({ userId: null, anonId: a, text: "What is MOQ?" });
    await rateMessage(out.messageId, -1, "too vague", { userId: null, anonId: a });
    await rateMessage(out.messageId, 1, null, { userId: null, anonId: a });
    await rateMessage(out.messageId, -1, "still vague", { userId: null, anonId: a });
    const rows = await sql`select rating, comment from public.assistant_feedback where message_id = ${out.messageId}`;
    expect(rows).toEqual([{ rating: -1, comment: "still vague" }]);
    await expect(rateMessage(out.messageId, 1, null, { userId: null, anonId: anon() })).rejects.toBeInstanceOf(ConversationNotFoundError);
    expect((await admin.lowRatedAnswers()).some((r) => r.answer.id === out.messageId && r.question === "What is MOQ?")).toBe(true);
    expect((await admin.listConversations({ lowRated: true })).some((r) => r.c.id === out.conversationId)).toBe(true);
  });

  it("limits guests per minute and per day, and sharing a number raises the daily limit", async () => {
    const a = anon();
    const first = await chat({ userId: null, anonId: a, text: "hello" });
    for (let i = 1; i < CHAT_LIMITS.perMinute.anon; i++) await chat({ userId: null, anonId: a, text: "hello", conversationId: first.conversationId });
    await expect(chat({ userId: null, anonId: a, text: "hello", conversationId: first.conversationId })).rejects.toMatchObject({ code: "RATE" });

    // Day limit: simulate a guest who already used today's allowance.
    const b = anon();
    const conv = await chat({ userId: null, anonId: b, text: "hello" });
    await sql`update public.rate_limits set count = ${CHAT_LIMITS.perDay.anon} where key = ${`chat:a:${b}:d`}`;
    await expect(chat({ userId: null, anonId: b, text: "hello", conversationId: conv.conversationId })).rejects.toMatchObject({ code: "DAILY_ANON" });
    await setConversationPhone(conv.conversationId, b, "+233241449999");
    await expect(chat({ userId: null, anonId: b, text: "hello", conversationId: conv.conversationId })).resolves.toMatchObject({ conversationId: conv.conversationId });
  });

  it("stops at the daily AI spend cap", async () => {
    await sql`insert into public.ai_usage (feature, model, cost_usd_micro, success) values ('test_cap', 'x', 6000000, true)`;
    await expect(chat({ userId: null, anonId: anon(), text: "hello" })).rejects.toSatisfy((e: unknown) => e instanceof ChatLimitError && e.code === "SPEND_CAP");
    await sql`delete from public.ai_usage where feature = 'test_cap'`;
  });

  it("falls back when web tools are refused, and apologises when the model is down", async () => {
    const mock = new MockLlmClient(1536);
    const seen: boolean[] = [];
    setLlmForTests({
      name: "flaky",
      embed: (t) => mock.embed(t),
      chat: async (req) => {
        seen.push(!!req.webTools);
        if (req.webTools) throw new LlmError("web tools unsupported", 400);
        return mock.chat(req);
      },
    });
    const ok = await chat({ userId: null, anonId: anon(), text: "hello" });
    expect(seen).toEqual([true, false]);
    expect(ok.content).toMatch(/Hello/);

    setLlmForTests({ name: "down", embed: (t) => mock.embed(t), chat: async () => { throw new LlmError("upstream 503", 503); } });
    const down = await chat({ userId: null, anonId: anon(), text: "hello" });
    expect(down.content).toMatch(/having trouble/);
    const [u] = await sql`select success, error from public.ai_usage where conversation_id = ${down.conversationId}`;
    expect(u).toMatchObject({ success: false });
    setLlmForTests(undefined);
  });

  describe("admin knowledge base", () => {
    it("publishes, re-indexes and reviews articles", async () => {
      const id = await admin.saveArticle(
        { title: "Test shipping marmalade", slug: "test-marmalade", category: "shipping", tags: "a, b", sourceUrls: "https://gra.gov.gh/", body: "Shipping marmalade jars needs bubble wrap and sea freight. [VERIFY] fees.", status: "published", reviewBy: "2027-06-01", markReviewed: false },
        STAFF,
      );
      expect((await sql`select count(*)::int as n from public.knowledge_chunks where article_id = ${id}`)[0]!.n).toBe(1);
      expect((await searchKnowledge("marmalade jars"))[0]?.slug).toBe("test-marmalade");
      await expect(
        admin.saveArticle({ id, title: "Test shipping marmalade", slug: "test-marmalade", category: "shipping", tags: "", sourceUrls: "", body: "Shipping marmalade jars. [VERIFY] fees.", status: "published", reviewBy: "", markReviewed: true }, STAFF),
      ).rejects.toThrow(/VERIFY/);
      await admin.saveArticle({ id, title: "Test shipping marmalade", slug: "test-marmalade", category: "shipping", tags: "", sourceUrls: "", body: "Shipping marmalade jars needs bubble wrap.", status: "draft", reviewBy: "", markReviewed: true }, STAFF);
      const [a] = await sql`select needs_review, last_reviewed_at, status from public.knowledge_articles where id = ${id}`;
      expect(a!.needs_review).toBe(false);
      expect(a!.last_reviewed_at).not.toBeNull();
      // Drafts are not searchable.
      expect((await sql`select count(*)::int as n from public.knowledge_chunks where article_id = ${id}`)[0]!.n).toBe(0);
      await expect(admin.saveArticle({ title: "Test clash", slug: "test-marmalade", category: "shipping", tags: "", sourceUrls: "", body: "Another body text here.", status: "draft", reviewBy: "", markReviewed: false }, STAFF)).rejects.toThrow(/slug/);
      await expect(admin.saveArticle({ title: "Test bad link", slug: "test-bad-link", category: "shipping", tags: "", sourceUrls: "gra.gov.gh", body: "Another body text here.", status: "draft", reviewBy: "", markReviewed: false }, STAFF)).rejects.toThrow(/Not a link/);
    });

    it("drafts an article from a knowledge gap and resolves the gap on publishing", async () => {
      const [gap] = await sql`insert into public.knowledge_gaps (question, topic) values ('test gap: can I ship shea butter by air?', 'shipping') returning id`;
      const articleId = await admin.draftArticleFromGap(gap!.id, STAFF);
      expect(await admin.draftArticleFromGap(gap!.id, STAFF)).toBe(articleId);
      const draft = await admin.getArticle(articleId);
      expect(draft).toMatchObject({ status: "draft", needsReview: true, category: "shipping" });
      expect(draft!.body).toContain("[VERIFY]");
      expect((await sql`select status from public.knowledge_gaps where id = ${gap!.id}`)[0]!.status).toBe("drafted");
      await admin.saveArticle({ id: articleId, title: draft!.title, slug: draft!.slug, category: "shipping", tags: "", sourceUrls: "", body: draft!.body, status: "published", reviewBy: "", markReviewed: false }, STAFF);
      expect((await sql`select status from public.knowledge_gaps where id = ${gap!.id}`)[0]!.status).toBe("resolved");
      const stats = await admin.assistantStats();
      expect(stats.conversationsToday).toBeGreaterThan(0);
    });
  });
});
