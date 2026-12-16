/**
 * Seeds placeholder data. Safe to re-run (upserts).
 *   pnpm db:seed
 *
 * Every pricing value below is a PLACEHOLDER: set real values in Admin > Pricing before launch.
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { mockEmbedding } from "../lib/ai/mock";
import { OpenRouterClient } from "../lib/ai/openrouter";
import * as schema from "../lib/db/schema";
import { chunkMarkdown } from "../lib/kb/chunk";
import { parseKbFile } from "../lib/kb/files";
import { estimatorRateCards, ITEM_PRESETS } from "./seed-shipping";

const url = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const ADMIN_PHONE = process.env.SEED_ADMIN_PHONE ?? "+233200000001";

/** Placeholder pricing config. Percentages in basis points, money in minor units. */
export const PRICING_DEFAULTS: { key: string; value: unknown; description: string }[] = [
  { key: "quote_validity_hours", value: 24, description: "How long a quote can be paid." },
  { key: "fx_margin_bps", value: 300, description: "Margin added on CNY->GHS conversion (300 = 3%). PLACEHOLDER." },
  { key: "service_fee_bps", value: 800, description: "Service fee on goods value (800 = 8%). PLACEHOLDER." },
  { key: "min_service_fee_minor", value: 3000, description: "Minimum service fee in pesewas (GH₵30). PLACEHOLDER." },
  { key: "china_delivery_default_cny_minor", value: 1000, description: "Default China domestic shipping per seller (¥10). PLACEHOLDER." },
  { key: "payment_fee_bps", value: 195, description: "Paystack local fee passed on to the customer (195 = 1.95%). Verify current Paystack Ghana pricing." },
  { key: "payment_fee_mode", value: "pass_on", description: "pass_on = customer pays the fee; absorb = FaBra absorbs it." },
  { key: "round_total_to_minor", value: 100, description: "Round quote totals up to the nearest GH₵1." },
  { key: "min_order_value_minor", value: 20000, description: "Minimum order value (GH₵200). PLACEHOLDER." },
  { key: "weight_tolerance_bps", value: 1000, description: "Actual weight may exceed estimate by 10% before a balance is raised. PLACEHOLDER." },
  {
    key: "default_weight_kg_by_category",
    value: { default: 0.5, clothing: 0.4, shoes: 1.0, electronics: 0.8, home: 1.5, beauty: 0.3 },
    description: "Used when a product has no weight; the quote line is marked estimated. PLACEHOLDER.",
  },
  {
    key: "delivery_fee_minor_by_region",
    value: { default: 6000, "Greater Accra": 3000, Ashanti: 4500 },
    description: "Door delivery fee in Ghana by region (pesewas); `default` for other regions. PLACEHOLDER.",
  },
  {
    key: "estimator",
    value: { spread_bps: 1000, fcl_suggest_cbm: 15, insurance_bps: 150 },
    description: "Shipping estimator: ± range (1000 = ±10%), CBM above which a full container is suggested, insurance as bps of declared value. PLACEHOLDER.",
  },
  { key: "default_cbm_per_kg", value: 0.005, description: "Volume estimate for sea freight when dimensions are unknown (m³ per kg). PLACEHOLDER." },
];

/** China -> Ghana purchase lanes. PLACEHOLDER rates: replace with your forwarder's rate sheet. */
const PURCHASE_RATE_CARDS = [
  {
    name: "China → Ghana air (PLACEHOLDER)",
    originCountry: "CN",
    originRegion: "China",
    destCountry: "GH",
    method: "air" as const,
    cargoType: "general" as const,
    pricing: {
      type: "per_kg",
      roundingKg: 0.5,
      breaks: [
        { minKg: 0, ratePerKgMinor: 1000 },
        { minKg: 21, ratePerKgMinor: 900 },
        { minKg: 46, ratePerKgMinor: 800 },
        { minKg: 100, ratePerKgMinor: 750 },
      ],
    },
    surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 3000, originFeeMinor: 0, destinationFeeMinor: 0 },
    volumetricDivisor: 6000,
    minChargeMinor: 1000,
    currency: "USD",
    transitDaysMin: 7,
    transitDaysMax: 14,
    forwarder: "Placeholder forwarder",
    validFrom: "2026-01-01",
    isPlaceholder: true,
  },
  {
    name: "China → Ghana sea LCL (PLACEHOLDER)",
    originCountry: "CN",
    originRegion: "China",
    destCountry: "GH",
    method: "sea_lcl" as const,
    cargoType: "general" as const,
    pricing: { type: "per_cbm", ratePerCbmMinor: 25000, minCbm: 0.1 },
    surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 0, destinationFeeMinor: 0 },
    volumetricDivisor: null,
    minChargeMinor: 2500,
    currency: "USD",
    transitDaysMin: 45,
    transitDaysMax: 60,
    forwarder: "Placeholder forwarder",
    validFrom: "2026-01-01",
    isPlaceholder: true,
  },
];

/** Ghana duty placeholders. [VERIFY] every figure with a licensed customs broker / GRA before launch. */
const DUTY_PLACEHOLDERS = [
  { itemCategory: "default", rateBps: 2000 },
  { itemCategory: "clothing", rateBps: 2000 },
  { itemCategory: "shoes", rateBps: 2000 },
  { itemCategory: "electronics", rateBps: 1000 },
  { itemCategory: "electronics_battery", rateBps: 1000 },
  { itemCategory: "beauty", rateBps: 2000 },
  { itemCategory: "home", rateBps: 2000 },
].map(({ itemCategory, rateBps }) => ({
  country: "GH",
  itemCategory,
  components: [{ name: "Duties and taxes (combined) [VERIFY]", rateBps }],
  notes: "PLACEHOLDER. Not a real tariff. Verify with a licensed customs broker before launch.",
  verified: false,
}));

const PROHIBITED = [
  { name: "Weapons and parts", rule: "prohibited" as const, keywords: ["gun", "pistol", "rifle", "ammunition", "taser", "stun gun", "crossbow", "枪", "弹药"], message: "We can't buy or ship weapons, weapon parts or ammunition." },
  { name: "Drugs and medicines", rule: "restricted" as const, keywords: ["medicine", "tablets", "capsules", "antibiotic", "syrup", "drug", "药"], message: "Medicines need a Ghana FDA permit, so we can't handle them through the app." },
  { name: "Explosives and flammables", rule: "prohibited" as const, keywords: ["firework", "fireworks", "explosive", "lighter fluid", "gas canister", "烟花"], message: "Explosive and flammable goods can't be shipped." },
  { name: "Counterfeit / replica branded goods", rule: "prohibited" as const, keywords: ["replica", "1:1", "aaa quality", "copy brand", "高仿", "复刻"], message: "We don't buy counterfeit or replica branded goods." },
  { name: "Adult content", rule: "prohibited" as const, keywords: ["adult toy", "sex toy", "成人用品"], message: "We don't handle adult content." },
  { name: "Live animals and plants", rule: "prohibited" as const, keywords: ["live animal", "seeds", "live plant", "活体"], message: "Live animals, plants and seeds need permits and can't be shipped." },
  { name: "Currency", rule: "prohibited" as const, keywords: ["banknote", "currency", "coins collection"], message: "We can't ship currency." },
  { name: "Batteries", rule: "surcharge" as const, keywords: ["battery", "power bank", "lithium", "电池", "充电宝"], message: "Items with batteries go by sea, or by air with a special-goods charge." },
  { name: "Liquids and cosmetics", rule: "sea_only" as const, keywords: ["perfume", "liquid", "nail polish", "aerosol", "香水"], message: "Liquids go by sea, or by air with a special-goods charge." },
];

const PICKUP_LOCATIONS = [
  { name: "FaBra Accra Hub (placeholder)", region: "Greater Accra", city: "Accra", address: "Set real address before launch", hours: "Mon–Sat 9am–6pm" },
  { name: "FaBra Kumasi Hub (placeholder)", region: "Ashanti", city: "Kumasi", address: "Set real address before launch", hours: "Mon–Sat 9am–6pm" },
];

async function main() {
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema });

  for (const row of PRICING_DEFAULTS) {
    await db
      .insert(schema.pricingConfig)
      .values({ ...row, value: row.value as object, isPlaceholder: true })
      .onConflictDoNothing();
  }

  for (const loc of PICKUP_LOCATIONS) {
    const existing = await db.execute(sql`select 1 from pickup_locations where name = ${loc.name}`);
    if (existing.length === 0) await db.insert(schema.pickupLocations).values(loc);
  }

  for (const card of [...PURCHASE_RATE_CARDS, ...estimatorRateCards()]) {
    const existing = await db.execute(sql`select 1 from rate_cards where name = ${card.name}`);
    if (existing.length === 0) await db.insert(schema.rateCards).values(card);
  }
  for (const p of ITEM_PRESETS) {
    await db.insert(schema.itemPresets).values(p).onConflictDoNothing();
  }
  for (const d of DUTY_PLACEHOLDERS) {
    await db.insert(schema.dutyConfig).values(d).onConflictDoNothing();
  }
  for (const item of PROHIBITED) {
    const existing = await db.execute(sql`select 1 from prohibited_items where name = ${item.name}`);
    if (existing.length === 0) await db.insert(schema.prohibitedItems).values(item);
  }

  // Admin user: create the auth user (phone, confirmed) if missing, then promote the profile.
  const authPhone = ADMIN_PHONE.replace(/^\+/, "");
  await db.execute(sql`
    insert into auth.users (id, phone, phone_confirmed_at, aud, role, instance_id)
    select gen_random_uuid(), ${authPhone}, now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'
    where not exists (select 1 from auth.users where phone = ${authPhone})
  `);
  // GoTrue can't read NULL in its token/text columns (real Supabase only; the test stub lacks
  // them): fill whichever exist with '' and set phone provider metadata. DO blocks can't take bind
  // parameters, so the phone (a digits-only constant) is checked and inlined.
  if (!/^\d{8,15}$/.test(authPhone)) throw new Error("ADMIN_PHONE must be E.164");
  await db.execute(
    sql.raw(`
    do $$
    declare col text;
    begin
      foreach col in array array['confirmation_token','recovery_token','email_change_token_new','email_change_token_current','email_change','phone_change','phone_change_token','reauthentication_token'] loop
        if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = col) then
          execute format('update auth.users set %I = coalesce(%I, '''') where phone = %L', col, col, '${authPhone}');
        end if;
      end loop;
      if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'raw_app_meta_data') then
        update auth.users
          set raw_app_meta_data = coalesce(raw_app_meta_data, '{"provider":"phone","providers":["phone"]}'::jsonb),
              raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb),
              created_at = coalesce(created_at, now()),
              updated_at = coalesce(updated_at, now())
          where phone = '${authPhone}';
      end if;
    end $$`),
  );
  await db.execute(sql`update public.users set role = 'admin', name = coalesce(name, 'FaBra Admin'), consent_at = coalesce(consent_at, now()) where phone = ${ADMIN_PHONE}`);

  await seedKnowledgeBase(db);

  console.log(`Seeded pricing config (${PRICING_DEFAULTS.length} keys, placeholders), pickup locations, admin ${ADMIN_PHONE}.`);
  console.log("Seeded placeholder rate cards (China, UAE, UK, USA, Turkey, Europe, Rest of world -> Ghana), item presets, duty placeholders [VERIFY] and prohibited items.");
  await client.end();
}

/**
 * Starter knowledge base (content/kb/*.md): DRAFTS marked "needs review", figures as [VERIFY].
 * Outside production they are published so the assistant has something to search in dev; in
 * production they stay drafts until a person reviews and publishes them in Admin > Assistant.
 * Existing articles are left alone (edits made in the admin panel win).
 */
async function seedKnowledgeBase(db: ReturnType<typeof drizzle<typeof schema>>) {
  const status = (process.env.SEED_KB_STATUS ?? (process.env.NODE_ENV === "production" ? "draft" : "published")) as "draft" | "published";
  const dir = path.join(process.cwd(), "content", "kb");
  const live = process.env.AI_MODE === "openrouter" && process.env.OPENROUTER_API_KEY;
  const llm = live
    ? new OpenRouterClient({
        apiKey: process.env.OPENROUTER_API_KEY!,
        baseUrl: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
        model: process.env.OPENROUTER_MODEL_AGENT ?? "",
        fallbacks: [],
        embeddingModel: process.env.OPENROUTER_EMBEDDING_MODEL ?? "openai/text-embedding-3-small",
        embeddingDimensions: schema.EMBEDDING_DIMENSIONS,
      })
    : null;
  let added = 0;
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
    const kb = parseKbFile(file.replace(/\.md$/, ""), await readFile(path.join(dir, file), "utf8"));
    const existing = await db.execute(sql`select 1 from knowledge_articles where slug = ${kb.slug}`);
    if (existing.length) continue;
    const [article] = await db
      .insert(schema.knowledgeArticles)
      .values({ slug: kb.slug, title: kb.title, body: kb.body, category: kb.category, tags: kb.tags, sourceUrls: kb.sourceUrls, status, needsReview: true })
      .returning({ id: schema.knowledgeArticles.id });
    if (status === "published") {
      const chunks = chunkMarkdown(kb.title, kb.body);
      const vectors = llm ? (await llm.embed(chunks)).vectors : chunks.map((c) => mockEmbedding(c, schema.EMBEDDING_DIMENSIONS));
      await db.insert(schema.knowledgeChunks).values(chunks.map((content, i) => ({ articleId: article!.id, chunkIndex: i, content, embedding: vectors[i]! })));
    }
    added++;
  }
  console.log(`Knowledge base: ${added} starter articles added as ${status} (needs review)${live ? "" : ", mock embeddings (run pnpm kb:reindex after switching AI_MODE=openrouter)"}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
