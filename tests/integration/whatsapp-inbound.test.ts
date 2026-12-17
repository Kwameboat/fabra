/** WhatsApp inbound messages answered by the assistant (mock model, mock WhatsApp) against a real Postgres. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.AI_MODE = "mock";
  process.env.WHATSAPP_MODE = "mock";
  process.env.JOBS_MODE = "inline";
}
const U = "56565656-5656-4656-8656-565656565656";
const STAFF = "57575757-5757-4757-8757-575757575757";
const GUEST = "+233241550001";
const CUSTOMER = "+233241550002";
const PHONES = [GUEST, CUSTOMER];

describe.skipIf(!url)("WhatsApp inbound assistant", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { handleWhatsAppWebhook } = await import("@/lib/whatsapp/webhook");
  const { signMeta, MOCK_WHATSAPP_APP_SECRET } = await import("@/lib/whatsapp/signature");
  const inbound = await import("@/lib/whatsapp/inbound");
  const { publish } = await import("@/lib/jobs");
  const { setLlmForTests } = await import("@/lib/ai/client");

  let seq = 0;
  const wamid = () => `wamid.test.${Date.now()}.${seq++}`;
  const webhook = (messages: unknown[]) => {
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", messages } }] }] });
    return handleWhatsAppWebhook(raw, signMeta(raw, MOCK_WHATSAPP_APP_SECRET));
  };
  const textMsg = (from: string, body: string, id = wamid()) => ({ id, from: from.slice(1), timestamp: "1", type: "text", text: { body } });
  /** Receives one text message through the webhook and answers it; returns the reply row (or null). */
  async function say(from: string, body: string) {
    const res = await webhook([textMsg(from, body)]);
    const id = res.inboundIds![0]!;
    const notificationId = await inbound.answerInbound(id);
    const [row] = await sql`select status, conversation_id from public.whatsapp_inbound where id = ${id}`;
    const [reply] = notificationId ? await sql`select template, body, cost_category, to_phone, user_id from public.notifications where id = ${notificationId}` : [null];
    return { id, status: row!.status as string, conversationId: row!.conversation_id as string | null, reply };
  }

  async function cleanup() {
    const convs = (await sql`select id from public.conversations where contact_phone in ${sql(PHONES)} or user_id = ${U}`).map((c) => c.id as string);
    await sql`delete from public.whatsapp_inbound where from_phone in ${sql(PHONES)}`;
    if (convs.length) {
      await sql`delete from public.support_tickets where conversation_id in ${sql(convs)}`;
      await sql`delete from public.conversations where id in ${sql(convs)}`;
    }
    await sql`delete from public.notifications where to_phone in ${sql(PHONES)}`;
    await sql`delete from public.quotes where user_id = ${U}`;
    await sql`delete from public.quote_requests where user_id = ${U}`;
    await sql`delete from public.rate_limits where key like ${`chat:u:${U}%`} or key like 'chat:a:wa:%'`;
    await sql`delete from auth.users where id in (${U}, ${STAFF})`;
  }

  beforeAll(async () => {
    setLlmForTests(undefined);
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${U}, ${CUSTOMER.slice(1)}), (${STAFF}, '233241550003')`;
    await sql`update public.users set role = 'staff' where id = ${STAFF}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  it("stores each inbound message once and parses text, photos and buttons", async () => {
    const id = wamid();
    const first = await webhook([
      textMsg(GUEST, "hello", id),
      { id: wamid(), from: GUEST.slice(1), type: "image", image: { id: "MEDIA1", caption: "this bag" } },
      { id: wamid(), from: GUEST.slice(1), type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Air freight" } } },
    ]);
    expect(first.status).toBe(200);
    expect(first.inboundIds).toHaveLength(3);
    const again = await webhook([textMsg(GUEST, "hello", id)]);
    expect(again.inboundIds).toEqual([]);
    const rows = await sql`select type, text, media_id from public.whatsapp_inbound where id in ${sql(first.inboundIds!)} order by received_at, type`;
    expect(rows.map((r) => [r.type, r.text, r.media_id]).sort()).toEqual([
      ["image", "this bag", "MEDIA1"],
      ["interactive", "Air freight", null],
      ["text", "hello", null],
    ]);
    await sql`delete from public.whatsapp_inbound where id in ${sql(first.inboundIds!)}`;
  });

  it("answers a guest with the assistant as a free-form service message, only once", async () => {
    const r = await say(GUEST, "How is sea freight charged per CBM?");
    expect(r.status).toBe("answered");
    expect(r.reply).toMatchObject({ template: "text", cost_category: "service", to_phone: GUEST, user_id: null });
    expect((r.reply!.body as string).length).toBeGreaterThan(40);
    expect(r.reply!.body).not.toMatch(/\*\*|^#/m);
    const [c] = await sql`select channel, anon_id, contact_phone from public.conversations where id = ${r.conversationId}`;
    expect(c).toEqual({ channel: "whatsapp", anon_id: `wa:${GUEST}`, contact_phone: GUEST });
    expect(await inbound.answerInbound(r.id)).toBeNull();
    // The next message continues the same conversation.
    const next = await say(GUEST, "And air freight?");
    expect(next.conversationId).toBe(r.conversationId);
  });

  it("treats a number with a FaBraH account as that signed-in customer and quotes a pasted link", async () => {
    const r = await say(CUSTOMER, "https://detail.1688.com/offer/624596478123.html");
    expect(r.status).toBe("answered");
    expect(r.reply!.user_id).toBe(U);
    expect(r.reply!.body).toMatch(/https?:\/\/\S+\/p\/1688\/624596478123/);
    const [c] = await sql`select user_id from public.conversations where id = ${r.conversationId}`;
    expect(c!.user_id).toBe(U);
  });

  it("hands off to a person, stays quiet while the ticket is open, and lets staff reply and hand back", async () => {
    const handoff = await say(CUSTOMER, "I want to speak to a person please");
    expect(handoff.status).toBe("handed_off");
    const quiet = await say(CUSTOMER, "hello? anyone there");
    expect(quiet.status).toBe("handed_off");
    expect(quiet.reply).toBeNull();
    const [m] = await sql`select content from public.messages where conversation_id = ${quiet.conversationId} and role = 'user' order by created_at desc limit 1`;
    expect(m!.content).toBe("hello? anyone there");

    const nid = await inbound.staffReply(quiet.conversationId!, "Hi, this is Ama from FaBraH. How can I help?", STAFF);
    const [n] = await sql`select template, body, to_phone from public.notifications where id = ${nid}`;
    expect(n).toEqual({ template: "text", body: "Hi, this is Ama from FaBraH. How can I help?", to_phone: CUSTOMER });
    const [staffMsg] = await sql`select staff_id from public.messages where conversation_id = ${quiet.conversationId} order by created_at desc limit 1`;
    expect(staffMsg!.staff_id).toBe(STAFF);

    await inbound.resumeAssistant(quiet.conversationId!, STAFF);
    const back = await say(CUSTOMER, "How is sea freight charged per CBM?");
    expect(back.status).toBe("answered");
  });

  it("staff can't send free-form text outside the 24-hour window, and staff replies open a ticket", async () => {
    const r = await say(GUEST, "What items are prohibited?");
    await sql`delete from public.support_tickets where conversation_id = ${r.conversationId}`;
    await inbound.staffReply(r.conversationId!, "Following up", STAFF);
    const [t] = await sql`select status, assigned_to from public.support_tickets where conversation_id = ${r.conversationId}`;
    expect(t).toEqual({ status: "pending", assigned_to: STAFF });
    await sql`update public.whatsapp_inbound set received_at = now() - interval '25 hours' where from_phone = ${GUEST}`;
    await expect(inbound.staffReply(r.conversationId!, "Still there?", STAFF)).rejects.toThrow(/24 hours/);
    await expect(inbound.staffReply(r.conversationId!, "  ", STAFF)).rejects.toThrow(/Type a reply/);
    await inbound.resumeAssistant(r.conversationId!, STAFF);
  });

  it("STOP and START switch order updates off and on", async () => {
    expect((await say(CUSTOMER, "STOP")).reply!.body).toMatch(/won't get order updates/);
    expect((await sql`select whatsapp_opt_in from public.users where id = ${U}`)[0]!.whatsapp_opt_in).toBe(false);
    expect((await say(CUSTOMER, "start")).status).toBe("opted_out");
    expect((await sql`select whatsapp_opt_in from public.users where id = ${U}`)[0]!.whatsapp_opt_in).toBe(true);
  });

  it("asks for text when it gets a voice note, and a photo with no caption in mock mode", async () => {
    const res = await webhook([
      { id: wamid(), from: GUEST.slice(1), type: "audio", audio: { id: "A1" } },
      { id: wamid(), from: GUEST.slice(1), type: "image", image: { id: "M2" } },
    ]);
    const [audioReply, photoReply] = await Promise.all(res.inboundIds!.map((id) => inbound.answerInbound(id)));
    const bodies = await sql`select id, body from public.notifications where id in (${audioReply!}, ${photoReply!})`;
    const byId = Object.fromEntries(bodies.map((b) => [b.id, b.body]));
    expect(byId[audioReply!]).toMatch(/text messages and photos/);
    expect(byId[photoReply!]).toMatch(/couldn't open that photo/);
  });

  it("runs end to end through the job queue (inline mode delivers to the dev inbox)", async () => {
    const res = await webhook([textMsg(GUEST, "How long does air freight take?")]);
    await publish("whatsapp/message.received", { inboundId: res.inboundIds![0]! });
    const [row] = await sql`select status, conversation_id from public.whatsapp_inbound where id = ${res.inboundIds![0]!}`;
    expect(row!.status).toBe("answered");
    const [n] = await sql`select status from public.notifications where to_phone = ${GUEST} and template = 'text' order by created_at desc limit 1`;
    expect(n!.status).toBe("mock");
  });
});
