import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { rateToScaled } from "@/lib/fx/decimal";
import { FX_PAIRS, type FxPair } from "@/lib/fx/types";
import { pricingConfigSchema } from "@/lib/pricing/types";
import { AdminError } from "./orders";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function audit(tx: Tx, tableName: string, recordKey: string, oldValue: unknown, newValue: unknown, userId: string) {
  await tx.insert(schema.configAuditLog).values({ tableName, recordKey, oldValue: oldValue ?? null, newValue: newValue ?? null, changedBy: userId });
}

export async function listPricingConfig() {
  return db.select().from(schema.pricingConfig).orderBy(asc(schema.pricingConfig.key));
}

/** Validates one pricing_config value against its schema, saves it, clears the placeholder flag and logs it. */
export async function updatePricingConfig(key: string, rawJson: string, userId: string) {
  const shape = pricingConfigSchema.shape as Record<string, z.ZodType>;
  const field = shape[key];
  if (!field) throw new AdminError(`Unknown setting ${key}`);
  let value: unknown;
  try {
    value = JSON.parse(rawJson);
  } catch {
    throw new AdminError("That isn't valid JSON (numbers as 300, text in \"quotes\").");
  }
  const parsed = field.safeParse(value);
  if (!parsed.success) throw new AdminError(`${key}: ${parsed.error.issues[0]?.message ?? "invalid value"}`);
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(schema.pricingConfig).where(eq(schema.pricingConfig.key, key)).for("update");
    if (!row) throw new AdminError(`Setting ${key} is missing; run the seed script.`);
    await tx.update(schema.pricingConfig).set({ value: parsed.data as object, isPlaceholder: false, updatedBy: userId, updatedAt: new Date() }).where(eq(schema.pricingConfig.key, key));
    await audit(tx, "pricing_config", key, row.value, parsed.data, userId);
  });
}

const RULES = ["prohibited", "restricted", "sea_only", "surcharge"] as const;
export const prohibitedInput = z.object({
  name: z.string().trim().min(2).max(80),
  rule: z.enum(RULES),
  keywords: z
    .string()
    .transform((s) => [...new Set(s.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean))])
    .pipe(z.array(z.string().max(60)).min(1, "Add at least one keyword").max(100)),
  message: z.string().trim().min(5).max(400),
  active: z.boolean(),
});
export type ProhibitedInput = z.infer<typeof prohibitedInput>;

export async function listProhibited() {
  return db.select().from(schema.prohibitedItems).orderBy(asc(schema.prohibitedItems.name));
}

export async function saveProhibited(id: string | null, input: ProhibitedInput, userId: string) {
  await db.transaction(async (tx) => {
    if (!id) {
      const [row] = await tx.insert(schema.prohibitedItems).values(input).returning();
      await audit(tx, "prohibited_items", row!.id, null, input, userId);
      return;
    }
    const [old] = await tx.select().from(schema.prohibitedItems).where(eq(schema.prohibitedItems.id, id)).for("update");
    if (!old) throw new AdminError("Rule not found");
    await tx.update(schema.prohibitedItems).set(input).where(eq(schema.prohibitedItems.id, id));
    await audit(tx, "prohibited_items", id, { name: old.name, rule: old.rule, keywords: old.keywords, message: old.message, active: old.active }, input, userId);
  });
}

export const pickupInput = z.object({
  name: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(40),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(200),
  gpsCode: z.string().trim().max(20).transform((v) => v || null),
  phone: z.string().trim().max(20).transform((v) => v || null),
  hours: z.string().trim().max(120).transform((v) => v || null),
  active: z.boolean(),
});
export type PickupInput = z.infer<typeof pickupInput>;

export async function listPickups() {
  return db.select().from(schema.pickupLocations).orderBy(asc(schema.pickupLocations.name));
}

export async function savePickup(id: string | null, input: PickupInput, userId: string) {
  await db.transaction(async (tx) => {
    if (!id) {
      const [row] = await tx.insert(schema.pickupLocations).values(input).returning();
      await audit(tx, "pickup_locations", row!.id, null, input, userId);
      return;
    }
    const [old] = await tx.select().from(schema.pickupLocations).where(eq(schema.pickupLocations.id, id)).for("update");
    if (!old) throw new AdminError("Pickup point not found");
    await tx.update(schema.pickupLocations).set(input).where(eq(schema.pickupLocations.id, id));
    const { createdAt: _c, id: _i, ...before } = old;
    await audit(tx, "pickup_locations", id, before, input, userId);
  });
}

export async function latestFxRows() {
  return Promise.all(
    FX_PAIRS.map(async (pair) => {
      const [base, quote] = pair.split("_") as [string, string];
      const [row] = await db
        .select()
        .from(schema.fxRates)
        .where(and(eq(schema.fxRates.base, base), eq(schema.fxRates.quote, quote)))
        .orderBy(desc(schema.fxRates.fetchedAt))
        .limit(1);
      return { pair, rate: row?.rate ?? null, source: row?.source ?? null, at: row?.fetchedAt ?? null };
    }),
  );
}

/** Manual FX override: stored as the newest rate (source=manual) so new quotes use it at once. */
export async function setFxOverride(pair: FxPair, rate: string, userId: string) {
  if (!FX_PAIRS.includes(pair)) throw new AdminError("Unknown currency pair");
  const clean = rate.trim();
  try {
    if (rateToScaled(clean) <= 0n) throw new Error();
  } catch {
    throw new AdminError("Enter the rate as a number, e.g. 2.0512");
  }
  const [base, quote] = pair.split("_") as [string, string];
  await db.transaction(async (tx) => {
    await tx.insert(schema.fxRates).values({ base, quote, rate: clean, source: "manual", setBy: userId });
    await audit(tx, "fx_rates", pair, null, { rate: clean, source: "manual" }, userId);
  });
}

export async function listAudit(limit = 200) {
  return db
    .select({ log: schema.configAuditLog, phone: schema.users.phone })
    .from(schema.configAuditLog)
    .leftJoin(schema.users, eq(schema.users.id, schema.configAuditLog.changedBy))
    .orderBy(desc(schema.configAuditLog.createdAt))
    .limit(limit);
}

/** Admins can make a customer staff (or back). Staff cannot change roles. */
export async function setUserRole(targetId: string, role: "customer" | "staff" | "admin", actor: { id: string; role: string }) {
  if (actor.role !== "admin") throw new AdminError("Only admins can change roles.");
  if (targetId === actor.id) throw new AdminError("You can't change your own role.");
  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, targetId)).for("update");
    if (!u) throw new AdminError("User not found");
    await tx.update(schema.users).set({ role, updatedAt: new Date() }).where(eq(schema.users.id, targetId));
    await audit(tx, "users.role", targetId, { role: u.role }, { role }, actor.id);
  });
}
