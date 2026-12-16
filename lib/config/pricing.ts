import "server-only";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { pricingConfigSchema, type PricingConfig, type PurchaseMethod } from "@/lib/pricing/types";
import { rateCardPricingSchema, surchargesSchema, type RateCard } from "@/lib/shipping/types";

/** Loads and validates every pricing_config row. Throws if a required key is missing. */
export async function loadPricingConfig(): Promise<PricingConfig> {
  const rows = await db.select().from(schema.pricingConfig);
  return pricingConfigSchema.parse(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}

/** China -> Ghana rate card for a purchase method (air = per kg, sea = LCL per CBM). */
export async function loadPurchaseRateCard(method: PurchaseMethod): Promise<RateCard | null> {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db
    .select()
    .from(schema.rateCards)
    .where(
      and(
        eq(schema.rateCards.active, true),
        eq(schema.rateCards.destCountry, "GH"),
        eq(schema.rateCards.originCountry, "CN"),
        eq(schema.rateCards.method, method === "air" ? "air" : "sea_lcl"),
        eq(schema.rateCards.cargoType, "general"),
        lte(schema.rateCards.validFrom, today),
        or(isNull(schema.rateCards.validTo), gte(schema.rateCards.validTo, today)),
      ),
    )
    .limit(1);
  const r = rows[0];
  return r ? toRateCard(r) : null;
}

/** A rate card by id, active or not (e.g. the one a quote was priced with). */
export async function loadRateCardById(id: string): Promise<RateCard | null> {
  const [r] = await db.select().from(schema.rateCards).where(eq(schema.rateCards.id, id));
  return r ? toRateCard(r) : null;
}

function toRateCard(r: typeof schema.rateCards.$inferSelect): RateCard {
  return {
    id: r.id,
    version: r.version,
    method: r.method,
    cargoType: r.cargoType,
    pricing: rateCardPricingSchema.parse(r.pricing),
    surcharges: surchargesSchema.parse(r.surcharges),
    volumetricDivisor: r.volumetricDivisor,
    minChargeMinor: r.minChargeMinor,
    currency: r.currency === "GHS" ? "GHS" : "USD",
    transitDaysMin: r.transitDaysMin,
    transitDaysMax: r.transitDaysMax,
  };
}

/** Total duty+tax bps per item category for Ghana (sum of components). */
export async function loadDutyBps(country = "GH"): Promise<Record<string, number>> {
  const rows = await db.select().from(schema.dutyConfig).where(eq(schema.dutyConfig.country, country));
  const out: Record<string, number> = {};
  for (const r of rows) {
    const comps = (r.components as { rateBps: number }[]) ?? [];
    out[r.itemCategory] = comps.reduce((s, c) => s + (Number.isInteger(c.rateBps) ? c.rateBps : 0), 0);
  }
  return out;
}

export async function loadProhibitedItems() {
  return db.select().from(schema.prohibitedItems).where(eq(schema.prohibitedItems.active, true));
}
