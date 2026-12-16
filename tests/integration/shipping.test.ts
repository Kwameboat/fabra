/** M7.5 shipping estimator against a real, seeded Postgres: estimates, leads, lead payments, rate cards, agent tools. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const storageDir = await mkdtemp(path.join(tmpdir(), "fabra-ship-"));
if (url) {
  process.env.DATABASE_URL = url;
  process.env.PAYSTACK_MODE = "mock";
  process.env.WHATSAPP_MODE = "mock";
  process.env.JOBS_MODE = "inline";
  process.env.STORAGE_MODE = "mock";
  process.env.STORAGE_MOCK_DIR = storageDir;
}
const STAFF = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";
const PHONE = "+233241990001";

describe.skipIf(!url)("shipping estimator", async () => {
  const sql = postgres(url ?? "", { max: 1, types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } } });
  const { createEstimate, getEstimate, EstimateError, estimatorAnalytics } = await import("@/lib/shipping/service");
  const { createLead, sendLeadQuote, LeadError, getLead, leadPayPath } = await import("@/lib/shipping/leads");
  const { confirmPayment } = await import("@/lib/orders/service");
  const { importRateCards, saveRateCard, exportRateCardsCsv, saveDuty, dutyInput } = await import("@/lib/admin/shipping");
  const { parseRateCsv } = await import("@/lib/shipping/rate-csv");
  const { runTool } = await import("@/lib/ai/tools");

  const UK_BOXES = {
    origin: { country: "GB", city: "London" },
    destination: { country: "GH", region: "Greater Accra", delivery: "pickup" },
    packages: [
      { lengthCm: 50, widthCm: 40, heightCm: 30, weightKg: 12, quantity: 1 },
      { lengthCm: 60, widthCm: 40, heightCm: 40, weightKg: 15, quantity: 1 },
    ],
  };

  async function cleanup() {
    const leads = (await sql`select id from public.shipping_leads where whatsapp_phone = ${PHONE} or contact_name like 'Test %'`).map((r) => r.id as string);
    if (leads.length) {
      await sql`delete from public.payments where lead_id in ${sql(leads)}`;
      await sql`delete from public.shipping_leads where id in ${sql(leads)}`;
    }
    await sql`delete from public.notifications where to_phone = ${PHONE}`;
    await sql`delete from public.rate_cards where name like 'Test lane%'`;
    await sql`delete from public.duty_config where item_category = 'test_cat'`;
    await sql`delete from public.config_audit_log where changed_by = ${STAFF}`;
    await sql`delete from auth.users where id = ${STAFF}`;
  }

  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${STAFF}, '233241990002')`;
    await sql`update public.users set role = 'staff' where id = ${STAFF}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
    await rm(storageDir, { recursive: true, force: true });
  });

  let shareId = "";

  it("estimates UK to Ghana for two boxes from the seeded placeholder cards and stores it", async () => {
    const est = await createEstimate(UK_BOXES, null);
    shareId = est.shareId;
    const methods = est.result.methods.map((m) => m.method);
    expect(methods).toEqual(expect.arrayContaining(["air", "express", "sea_lcl"]));
    expect(methods).not.toContain("sea_fcl_20");
    expect(est.result.methods.every((m) => m.isPlaceholder && m.laneMatch === "country" && m.lowMinor < m.highMinor)).toBe(true);
    expect(est.result.methods[0]!.tags).toContain("cheapest");
    expect(est.result.duty).toBe("needs_value");
    const [row] = await sql`select had_rates, origin_country, rate_card_versions from public.shipping_estimates where share_id = ${shareId}`;
    expect(row).toMatchObject({ had_rates: true, origin_country: "GB" });
    expect(row!.rate_card_versions).toHaveLength(methods.length);
    expect((await getEstimate(shareId))!.result.methods).toHaveLength(methods.length);
    expect(await getEstimate("nope!")).toBeNull();
  });

  it("uses presets for duty and cargo type, and includes duty when a value is given", async () => {
    const est = await createEstimate({ ...UK_BOXES, packages: [{ lengthCm: 45, widthCm: 32, heightCm: 10, weightKg: 3, quantity: 2, preset: "laptop" }], declaredValue: { amount: 1200, currency: "USD" } }, null);
    expect(est.inputs.cargoType).toBe("batteries");
    expect(est.result.duty).toBe("included");
    expect(est.result.methods.every((m) => m.breakdown.dutyMinor > 0)).toBe(true);
    expect(est.presetNames).toEqual({ laptop: "Laptop" });
  });

  it("refuses prohibited goods and bad input with a clear message", async () => {
    await expect(createEstimate({ ...UK_BOXES, description: "a pistol and ammunition" }, null)).rejects.toThrow(/weapons/);
    await expect(createEstimate({ ...UK_BOXES, packages: [] }, null)).rejects.toBeInstanceOf(EstimateError);
    await expect(createEstimate({ ...UK_BOXES, origin: { country: "XX" } }, null)).rejects.toThrow(/country/);
  });

  it("shows no rates rather than a made-up price, and counts the route for staff", async () => {
    const est = await createEstimate({ ...UK_BOXES, destination: { country: "NG" } }, null);
    expect(est.result.noRates).toBe(true);
    const stats = await estimatorAnalytics(1);
    expect(stats.missing).toContainEqual(expect.objectContaining({ origin: "GB", dest: "NG" }));
    expect(stats.estimates).toBeGreaterThan(0);
  });

  let leadId = "";
  it("turns an estimate into a lead with photos", async () => {
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#c00" } }).png().toBuffer();
    await expect(createLead({ shareId, contactName: "Test Ama", whatsappPhone: "123" }, null)).rejects.toBeInstanceOf(LeadError);
    await expect(createLead({ shareId: "missing123", contactName: "Test Ama", whatsappPhone: "0241990001" }, null)).rejects.toThrow(/expired/);
    ({ leadId } = await createLead({ shareId, contactName: "Test Ama Mensah", whatsappPhone: "024 199 0001", pickupAddress: "10 Downing St", preferredDate: "", notes: "Fragile" }, null, [png]));
    const lead = await getLead(leadId);
    expect(lead!.lead).toMatchObject({ status: "NEW", whatsappPhone: PHONE, preferredDate: null });
    expect(lead!.estimate!.shareId).toBe(shareId);
    expect(lead!.photoUrls[0]).toMatch(/^\/api\/dev\/files\/lead-photos\/leads\//);
  });

  it("sends a firm quote with a pay link on WhatsApp and books the lead once paid", async () => {
    await expect(sendLeadQuote(leadId, { quoteMinor: 100000, payMinor: 200000 }, STAFF)).rejects.toThrow(/at most the quote/);
    const first = await sendLeadQuote(leadId, { quoteMinor: 120000, payMinor: 50000 }, STAFF);
    const { reference, url: payUrl } = await sendLeadQuote(leadId, { quoteMinor: 125000, payMinor: 50000 }, STAFF);
    expect(payUrl).toContain(`/${leadPayPath(reference)}`);
    const pays = await sql`select reference, status, kind, amount_minor from public.payments where lead_id = ${leadId} order by created_at`;
    expect(pays.map((p) => [p.reference, p.status])).toEqual([
      [first.reference, "abandoned"],
      [reference, "pending"],
    ]);
    const [lead] = await sql`select status, firm_quote_minor, assigned_to from public.shipping_leads where id = ${leadId}`;
    expect(lead).toMatchObject({ status: "QUOTED", firm_quote_minor: 125000, assigned_to: STAFF });
    const notes = await sql`select template, body, params, user_id from public.notifications where to_phone = ${PHONE} order by created_at`;
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatchObject({ template: "shipping_quote", user_id: null });
    expect(notes[1]!.body).toContain("London, United Kingdom to Greater Accra, Ghana");
    expect(notes[1]!.body).toContain("GH₵1,250.00");
    expect(notes[1]!.params._button).toBe(leadPayPath(reference));

    const r = await confirmPayment({ reference, status: "success", amountMinor: 50000, currency: "GHS", channel: "mobile_money", providerTransactionId: "t", paidAt: null, raw: {} }, { type: "webhook" });
    expect(r.outcome).toBe("paid");
    expect((await sql`select status from public.shipping_leads where id = ${leadId}`)[0]!.status).toBe("BOOKED");
    await expect(sendLeadQuote(leadId, { quoteMinor: 1, payMinor: 1 }, STAFF)).rejects.toThrow(/BOOKED/);
  });

  it("imports rate sheets all-or-nothing and versions edits", async () => {
    const sheet = ["name,origin_country,method,weight_breaks,transit_days_min,transit_days_max,valid_from", "Test lane Lagos air,NG,air,0:5.00,3,5,2026-01-01"].join("\n");
    const { cards } = parseRateCsv(sheet);
    expect(await importRateCards(cards, STAFF)).toEqual({ added: 1, updated: 0 });
    const [card] = await sql`select id, version, is_placeholder from public.rate_cards where name = 'Test lane Lagos air'`;
    expect(card).toMatchObject({ version: 1, is_placeholder: false });
    await saveRateCard({ ...cards[0]!, id: card!.id, transitDaysMax: 6 }, STAFF);
    expect((await sql`select version, transit_days_max from public.rate_cards where id = ${card!.id}`)[0]).toMatchObject({ version: 2, transit_days_max: 6 });
    const csv = await exportRateCardsCsv();
    expect(csv).toContain("Test lane Lagos air");
    expect(csv.split("\r\n")[0]).toMatch(/^id,name,origin_country/);
    // Lagos now has an air price.
    expect((await createEstimate({ ...UK_BOXES, origin: { country: "NG" } }, null)).result.methods.find((m) => m.method === "air")!.rateCardId).toBe(card!.id);
    const audits = await sql`select count(*)::int as n from public.config_audit_log where table_name = 'rate_cards' and changed_by = ${STAFF}`;
    expect(audits[0]!.n).toBe(2);
  });

  it("saves duty config from the admin format", async () => {
    await saveDuty(dutyInput.parse({ country: "GH", itemCategory: "test_cat", components: "Import duty: 20; VAT: 15 on CIF+duty", notes: "", verified: false }), STAFF);
    const [row] = await sql`select components from public.duty_config where item_category = 'test_cat'`;
    expect(row!.components).toEqual([
      { name: "Import duty", rateBps: 2000, base: "cif", kind: "duty" },
      { name: "VAT", rateBps: 1500, base: "cif_plus_duty" },
    ]);
    expect(dutyInput.safeParse({ country: "GH", itemCategory: "x_y", components: "twenty percent", notes: "", verified: false }).success).toBe(false);
  });

  it("gives the assistant estimate_shipping and create_shipping_lead", async () => {
    const ctx = { userId: null, conversationId: "00000000-0000-4000-8000-000000000000", imagePaths: [] };
    const est = await runTool("estimate_shipping", JSON.stringify({ origin: "Dubai", destination: "Kumasi", items: [{ preset: "fridges", quantity: 2 }] }), ctx);
    expect(est.error).toBeUndefined();
    expect(est.summary).toMatch(/Dubai, United Arab Emirates to Kumasi, Ghana/);
    expect(est.summary).toMatch(/Air freight: GH₵/);
    const estimateId = (est.data as { estimateId: string }).estimateId;
    const missing = await runTool("estimate_shipping", JSON.stringify({ origin: "UK", items: [{ preset: "spaceship" }] }), ctx);
    expect(missing.error).toBe("MISSING_DETAILS");
    expect((await runTool("estimate_shipping", JSON.stringify({ origin: "Atlantis", items: [{ preset: "fridge" }] }), ctx)).error).toBe("UNKNOWN_ORIGIN");

    expect((await runTool("create_shipping_lead", JSON.stringify({ estimateId, contactName: "Test Kofi" }), ctx)).error).toBe("NEED_PHONE");
    const lead = await runTool("create_shipping_lead", JSON.stringify({ estimateId, contactName: "Test Kofi", whatsappPhone: "0241990001" }), ctx);
    expect(lead.summary).toMatch(/request L-[0-9A-F]{8} is with our shipping team/);
  });
});
