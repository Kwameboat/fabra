/**
 * Seeds placeholder data. Safe to re-run (upserts).
 *   pnpm db:seed
 *
 * Every pricing value below is a PLACEHOLDER: set real values in Admin > Pricing before launch.
 */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../lib/db/schema";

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

  // Admin user: create the auth user (phone, confirmed) if missing, then promote the profile.
  const authPhone = ADMIN_PHONE.replace(/^\+/, "");
  await db.execute(sql`
    insert into auth.users (id, phone, phone_confirmed_at, aud, role, instance_id)
    select gen_random_uuid(), ${authPhone}, now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'
    where not exists (select 1 from auth.users where phone = ${authPhone})
  `);
  await db.execute(sql`update public.users set role = 'admin', name = coalesce(name, 'FaBra Admin'), consent_at = coalesce(consent_at, now()) where phone = ${ADMIN_PHONE}`);

  console.log(`Seeded pricing config (${PRICING_DEFAULTS.length} keys, placeholders), pickup locations, admin ${ADMIN_PHONE}.`);
  console.log("Mock products, rate cards, presets and KB drafts are seeded in later milestones.");
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
