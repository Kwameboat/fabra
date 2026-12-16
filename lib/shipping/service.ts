import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { loadPricingConfig, loadProhibitedItems } from "@/lib/config/pricing";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { getCurrentRates } from "@/lib/fx/service";
import { trackServer } from "@/lib/analytics/server";
import { logger } from "@/lib/logger";
import { deliveryFeeFor } from "@/lib/pricing/delivery";
import { checkProhibited } from "@/lib/pricing/prohibited";
import { countryName, isCountryCode } from "./countries";
import { estimateShipping, toMetric, type EstimateConfig, type EstimateRequest, type EstimateResult, type LaneCard, type MethodEstimate } from "./estimate";
import { CARGO_TYPES, rateCardPricingSchema, SHIPPING_METHODS, surchargesSchema, type ShippingMethod } from "./types";

export class EstimateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EstimateError";
  }
}

const dim = z.coerce.number().positive("Enter every size above zero").max(1500, "That's bigger than we can ship as a package");
export const packageInputSchema = z.object({
  lengthCm: dim,
  widthCm: dim,
  heightCm: dim,
  weightKg: z.coerce.number().positive("Enter a weight above zero").max(30_000),
  quantity: z.coerce.number().int().min(1).max(500).default(1),
  /** Item preset the row came from (names the goods for the prohibited check and duty category). */
  preset: z.string().max(60).optional(),
});

export const estimateInputSchema = z.object({
  origin: z.object({ country: z.string().length(2).toUpperCase().refine(isCountryCode, "Choose a country"), city: z.string().trim().max(80).optional() }),
  destination: z
    .object({
      country: z.string().length(2).toUpperCase().refine(isCountryCode, "Choose a country").default("GH"),
      city: z.string().trim().max(80).optional(),
      region: z.string().trim().max(60).optional(),
      delivery: z.enum(["pickup", "door"]).default("pickup"),
    })
    .default({ country: "GH", delivery: "pickup" }),
  packages: z.array(packageInputSchema).min(1, "Add at least one item or box").max(20),
  units: z.object({ length: z.enum(["cm", "in"]).default("cm"), weight: z.enum(["kg", "lb"]).default("kg") }).default({ length: "cm", weight: "kg" }),
  cargoType: z.enum(CARGO_TYPES).default("general"),
  /** Free-text description of the goods (checked against prohibited items). */
  description: z.string().trim().max(300).optional(),
  declaredValue: z.object({ amount: z.coerce.number().nonnegative().max(10_000_000), currency: z.enum(["USD", "GHS"]) }).optional(),
  insurance: z.boolean().default(false),
  methods: z.array(z.enum(SHIPPING_METHODS)).max(5).optional(),
});
export type EstimateInput = z.input<typeof estimateInputSchema>;
export type ParsedEstimateInput = z.output<typeof estimateInputSchema>;

/** Source of lanes and prices (§4.7). Results from all enabled sources are merged per method. */
export interface RateSource {
  readonly name: string;
  cards(destCountry: string): Promise<LaneCard[]>;
}

/** Default source: rate cards managed in the admin panel. */
export const rateCardSource: RateSource = {
  name: "rate_cards",
  async cards(destCountry) {
    const rows = await db
      .select()
      .from(schema.rateCards)
      .where(and(eq(schema.rateCards.active, true), eq(schema.rateCards.destCountry, destCountry)));
    return rows.map(toLaneCard);
  },
};

/**
 * Live courier / freight-rate APIs (skeleton, LIVE_CARRIER_RATES). Each adapter must map its
 * answer into a LaneCard-like price and respect the timeout so a slow API never blocks the page.
 * TODO(M9+): DHL Express / FedEx / UPS rating APIs and a sea-freight rate API, behind their own
 * env keys. Never called in tests.
 */
export const liveCarrierSource: RateSource = {
  name: "live_carriers",
  async cards() {
    return [];
  },
};

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

export function toLaneCard(r: typeof schema.rateCards.$inferSelect): LaneCard {
  return {
    id: r.id,
    version: r.version,
    name: r.name,
    method: r.method,
    cargoType: r.cargoType,
    pricing: rateCardPricingSchema.parse(r.pricing),
    surcharges: surchargesSchema.parse(r.surcharges),
    volumetricDivisor: r.volumetricDivisor,
    minChargeMinor: r.minChargeMinor,
    currency: r.currency === "GHS" ? "GHS" : "USD",
    transitDaysMin: r.transitDaysMin,
    transitDaysMax: r.transitDaysMax,
    originCountry: r.originCountry,
    originRegion: r.originRegion,
    originCity: r.originCity,
    destCountry: r.destCountry,
    destCity: r.destCity,
    forwarder: r.forwarder,
    validFrom: r.validFrom,
    validTo: r.validTo,
    isPlaceholder: r.isPlaceholder,
  };
}

async function loadCards(destCountry: string): Promise<LaneCard[]> {
  const sources = [rateCardSource, ...(env().LIVE_CARRIER_RATES ? [liveCarrierSource] : [])];
  const lists = await Promise.all(
    sources.map((s) =>
      withTimeout(
        s.cards(destCountry).catch((err) => {
          logger.warn({ source: s.name, err: (err as Error).message }, "rate source failed");
          return [] as LaneCard[];
        }),
        s === rateCardSource ? 30_000 : env().LIVE_CARRIER_TIMEOUT_MS,
        [] as LaneCard[],
      ),
    ),
  );
  return lists.flat();
}

export const ESTIMATOR_DEFAULTS = { spread_bps: 1000, fcl_suggest_cbm: 15, insurance_bps: 150 };

export async function listPresets() {
  return db.select().from(schema.itemPresets).orderBy(schema.itemPresets.sortOrder, schema.itemPresets.name);
}

/** Duty bps for the goods: the highest of the categories present (conservative), else "default". */
async function dutyFor(country: string, categories: string[]): Promise<{ bps: number | null; verified: boolean }> {
  const rows = await db.select().from(schema.dutyConfig).where(eq(schema.dutyConfig.country, country));
  if (!rows.length) return { bps: null, verified: false };
  const byCat = new Map(rows.map((r) => [r.itemCategory, r]));
  const picked = (categories.length ? categories : ["default"]).map((c) => byCat.get(c) ?? byCat.get("default")).filter((r): r is NonNullable<typeof r> => !!r);
  if (!picked.length) return { bps: null, verified: false };
  const bpsOf = (r: (typeof picked)[number]) => ((r.components as { rateBps?: number }[]) ?? []).reduce((s, c) => s + (Number.isInteger(c.rateBps) ? c.rateBps! : 0), 0);
  const top = picked.reduce((a, b) => (bpsOf(b) > bpsOf(a) ? b : a));
  return { bps: bpsOf(top), verified: picked.every((r) => r.verified) };
}

export interface Estimate {
  shareId: string;
  inputs: ParsedEstimateInput;
  result: EstimateResult;
  createdAt: Date;
  /** Preset names by slug, for display. */
  presetNames: Record<string, string>;
}

/** Validates, checks prohibited goods, prices every matching lane and stores the estimate. */
export async function createEstimate(raw: unknown, userId: string | null): Promise<Estimate> {
  const parsed = estimateInputSchema.safeParse(raw);
  if (!parsed.success) throw new EstimateError(parsed.error.issues[0]?.message ?? "Check the details and try again.");
  const input = parsed.data;

  const slugs = [...new Set(input.packages.map((p) => p.preset).filter((s): s is string => !!s))];
  const presets = slugs.length ? await db.select().from(schema.itemPresets).where(inArray(schema.itemPresets.slug, slugs)) : [];
  const presetNames = Object.fromEntries(presets.map((p) => [p.slug, p.name]));

  const rules = await loadProhibitedItems();
  const check = checkProhibited({ titleEn: [input.description ?? "", ...presets.map((p) => p.name)].join(" ") }, rules);
  if (check.blocked) throw new EstimateError(check.matches.find((m) => m.rule === "prohibited" || m.rule === "restricted")!.message);
  // Batteries/liquids named in the description count as special cargo even if "general" was picked.
  const presetCargo = presets.find((p) => p.cargoType !== "general")?.cargoType;
  const cargoType = input.cargoType !== "general" ? input.cargoType : check.specialGoods ? (/batter|power bank|lithium/i.test(input.description ?? "") ? "batteries" : "liquids") : (presetCargo ?? "general");

  const [config, fx, cards, duty] = await Promise.all([
    loadPricingConfig(),
    getCurrentRates(),
    loadCards(input.destination.country),
    dutyFor(input.destination.country, [...new Set(presets.map((p) => p.category))]),
  ]);
  const est = config.estimator ?? ESTIMATOR_DEFAULTS;
  const ghDoor = input.destination.country === "GH" && input.destination.delivery === "door";
  const estConfig: EstimateConfig = {
    spreadBps: est.spread_bps,
    fclSuggestCbm: est.fcl_suggest_cbm,
    insuranceBps: est.insurance_bps,
    usdGhs: fx.USD_GHS,
    dutyBps: duty.bps,
    dutyVerified: duty.verified,
    localDeliveryGhsMinor: ghDoor ? deliveryFeeFor(input.destination.region ?? "default", config) : 0,
    today: new Date().toISOString().slice(0, 10),
  };
  const req: EstimateRequest = {
    origin: input.origin,
    destination: input.destination,
    packages: input.packages.map((p) => toMetric({ ...p }, input.units)),
    cargoType,
    declaredValue: input.declaredValue ? { amountMinor: Math.round(input.declaredValue.amount * 100), currency: input.declaredValue.currency } : undefined,
    insurance: input.insurance,
    methods: input.methods,
  };
  const result = estimateShipping(req, cards, estConfig);

  const shareId = randomBytes(9).toString("base64url");
  await db.insert(schema.shippingEstimates).values({
    shareId,
    userId,
    inputs: { ...input, cargoType },
    results: result,
    rateCardVersions: result.methods.map((m) => ({ id: m.rateCardId, version: m.rateCardVersion })),
    hadRates: !result.noRates,
    originCountry: input.origin.country,
    destCountry: input.destination.country,
  });
  trackServer("shipping_estimate_created", userId, { origin: input.origin.country, destination: input.destination.country, hadRates: !result.noRates, methods: result.methods.length });
  return { shareId, inputs: { ...input, cargoType }, result, createdAt: new Date(), presetNames };
}

export async function getEstimate(shareId: string): Promise<(Estimate & { id: string }) | null> {
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(shareId)) return null;
  const [row] = await db.select().from(schema.shippingEstimates).where(eq(schema.shippingEstimates.shareId, shareId));
  if (!row) return null;
  const inputs = row.inputs as ParsedEstimateInput;
  const slugs = [...new Set(inputs.packages.map((p) => p.preset).filter((s): s is string => !!s))];
  const presets = slugs.length ? await db.select({ slug: schema.itemPresets.slug, name: schema.itemPresets.name }).from(schema.itemPresets).where(inArray(schema.itemPresets.slug, slugs)) : [];
  return { id: row.id, shareId: row.shareId, inputs, result: row.results as EstimateResult, createdAt: row.createdAt, presetNames: Object.fromEntries(presets.map((p) => [p.slug, p.name])) };
}

export const METHOD_LABELS: Record<ShippingMethod, string> = {
  express: "Express courier",
  air: "Air freight",
  sea_lcl: "Sea (shared container)",
  sea_fcl_20: "Sea, full 20ft container",
  sea_fcl_40: "Sea, full 40ft container",
};

export function routeLabel(inputs: Pick<ParsedEstimateInput, "origin" | "destination">): string {
  const o = inputs.origin.city ? `${inputs.origin.city}, ${countryName(inputs.origin.country)}` : countryName(inputs.origin.country);
  const d = inputs.destination.city || inputs.destination.region ? `${inputs.destination.city || inputs.destination.region}, ${countryName(inputs.destination.country)}` : countryName(inputs.destination.country);
  return `${o} to ${d}`;
}

/** One-line summary per method for WhatsApp shares and the assistant. */
export function methodSummary(m: MethodEstimate, fmt: (minor: number) => string): string {
  return `${METHOD_LABELS[m.method]}: ${fmt(m.lowMinor)}–${fmt(m.highMinor)}, ${m.transitDaysMin}–${m.transitDaysMax} days${m.tags.length ? ` (${m.tags.join(", ")})` : ""}`;
}

/** Most-searched routes that had no rates (which forwarders to sign up) and estimate → lead conversion. */
export async function estimatorAnalytics(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [missing, totals] = await Promise.all([
    db
      .select({ origin: schema.shippingEstimates.originCountry, dest: schema.shippingEstimates.destCountry, n: sql<number>`count(*)::int` })
      .from(schema.shippingEstimates)
      .where(and(eq(schema.shippingEstimates.hadRates, false), sql`${schema.shippingEstimates.createdAt} >= ${since.toISOString()}`))
      .groupBy(schema.shippingEstimates.originCountry, schema.shippingEstimates.destCountry)
      .orderBy(desc(sql`count(*)`))
      .limit(10),
    db.execute<{ estimates: number; leads: number; booked: number }>(sql`
      select
        (select count(*)::int from shipping_estimates where created_at >= ${since.toISOString()}) as estimates,
        (select count(*)::int from shipping_leads where created_at >= ${since.toISOString()}) as leads,
        (select count(*)::int from shipping_leads where created_at >= ${since.toISOString()} and status in ('BOOKED', 'CLOSED_WON')) as booked
    `),
  ]);
  return { missing, ...(totals[0] ?? { estimates: 0, leads: 0, booked: 0 }) };
}
