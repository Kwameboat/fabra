import "server-only";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { toCsv } from "@/lib/csv";
import { db, schema } from "@/lib/db";
import { parseRateCsv, RATE_CSV_HEADERS, rateCardToRecord, type RateCardInput } from "@/lib/shipping/rate-csv";
import { toLaneCard } from "@/lib/shipping/service";
import { CARGO_TYPES } from "@/lib/shipping/types";
import { AdminError } from "./orders";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function audit(tx: Tx, tableName: string, recordKey: string, oldValue: unknown, newValue: unknown, userId: string | null) {
  await tx.insert(schema.configAuditLog).values({ tableName, recordKey, oldValue: oldValue ?? null, newValue: newValue ?? null, changedBy: userId });
}

export async function listRateCards() {
  return db
    .select()
    .from(schema.rateCards)
    .orderBy(asc(schema.rateCards.destCountry), asc(schema.rateCards.originRegion), asc(schema.rateCards.originCountry), asc(schema.rateCards.method));
}

export async function getRateCard(id: string) {
  const [row] = await db.select().from(schema.rateCards).where(eq(schema.rateCards.id, id));
  return row ?? null;
}

export function rateCardRecord(row: typeof schema.rateCards.$inferSelect) {
  return rateCardToRecord({ ...toLaneCard(row), active: row.active });
}

function values(c: RateCardInput) {
  const { id: _id, ...rest } = c;
  return { ...rest, isPlaceholder: false, updatedAt: new Date() };
}

async function saveInTx(tx: Tx, c: RateCardInput, userId: string | null): Promise<string> {
  if (!c.id) {
    const [row] = await tx.insert(schema.rateCards).values(values(c)).returning({ id: schema.rateCards.id });
    await audit(tx, "rate_cards", row!.id, null, c, userId);
    return row!.id;
  }
  const [old] = await tx.select().from(schema.rateCards).where(eq(schema.rateCards.id, c.id)).for("update");
  if (!old) throw new AdminError(`Rate card ${c.id} not found (leave id empty to add a new lane)`);
  // Each change gets a new version so stored estimates say which prices they used.
  await tx
    .update(schema.rateCards)
    .set({ ...values(c), version: sql`${schema.rateCards.version} + 1` })
    .where(eq(schema.rateCards.id, c.id));
  await audit(tx, "rate_cards", c.id, rateCardRecord(old), c, userId);
  return c.id;
}

export async function saveRateCard(c: RateCardInput, userId: string): Promise<string> {
  return db.transaction((tx) => saveInTx(tx, c, userId));
}

/** Imports a whole rate sheet in one transaction: rows with an id update that lane, others add one. */
export async function importRateCards(cards: RateCardInput[], userId: string | null): Promise<{ added: number; updated: number }> {
  if (!cards.length) throw new AdminError("No rate cards in the file.");
  if (cards.length > 500) throw new AdminError("Import at most 500 lanes at a time.");
  return db.transaction(async (tx) => {
    let added = 0;
    for (const c of cards) {
      await saveInTx(tx, c, userId);
      if (!c.id) added++;
    }
    return { added, updated: cards.length - added };
  });
}

export async function exportRateCardsCsv(): Promise<string> {
  const rows = await listRateCards();
  return toCsv([...RATE_CSV_HEADERS], rows.map((r) => RATE_CSV_HEADERS.map((h) => rateCardRecord(r)[h])));
}

// --- Item presets -------------------------------------------------------------------------------

const size = z.coerce.number().positive().max(2000);
export const presetInput = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,40}$/, "Slug: lowercase letters, numbers and dashes"),
  name: z.string().trim().min(2).max(60),
  icon: z
    .string()
    .trim()
    .max(8)
    .transform((v) => v || null),
  category: z.string().trim().min(2).max(40),
  cargoType: z.enum(CARGO_TYPES),
  weightKg: size,
  lengthCm: size,
  widthCm: size,
  heightCm: size,
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
});
export type PresetInput = z.infer<typeof presetInput>;

export async function listPresetsAdmin() {
  return db.select().from(schema.itemPresets).orderBy(asc(schema.itemPresets.sortOrder), asc(schema.itemPresets.name));
}

export async function savePreset(id: string | null, input: PresetInput, userId: string) {
  const v = { ...input, weightKg: String(input.weightKg), lengthCm: String(input.lengthCm), widthCm: String(input.widthCm), heightCm: String(input.heightCm) };
  await db.transaction(async (tx) => {
    if (!id) {
      const [row] = await tx.insert(schema.itemPresets).values(v).onConflictDoNothing().returning({ id: schema.itemPresets.id });
      if (!row) throw new AdminError("A preset with that slug already exists.");
      await audit(tx, "item_presets", row.id, null, input, userId);
      return;
    }
    const [old] = await tx.select().from(schema.itemPresets).where(eq(schema.itemPresets.id, id)).for("update");
    if (!old) throw new AdminError("Preset not found");
    await tx.update(schema.itemPresets).set(v).where(eq(schema.itemPresets.id, id));
    await audit(tx, "item_presets", id, old, input, userId);
  });
}

export async function deletePreset(id: string, userId: string) {
  await db.transaction(async (tx) => {
    const [old] = await tx.delete(schema.itemPresets).where(eq(schema.itemPresets.id, id)).returning();
    if (!old) throw new AdminError("Preset not found");
    await audit(tx, "item_presets", id, old, null, userId);
  });
}

// --- Duty config ------------------------------------------------------------------------------

export const dutyInput = z.object({
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Country: 2-letter code"),
  itemCategory: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{2,40}$/, "Category: lowercase letters, numbers and _"),
  /** "Import duty: 20; VAT: 15" (percent). */
  components: z.string().transform((s, ctx) => {
    const parts = s
      .split(/[;\n]/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const m = /^(.+?)\s*[:=]\s*(\d+(?:\.\d{1,2})?)\s*%?$/.exec(p);
        return m ? { name: m[1]!.trim(), rateBps: Math.round(Number(m[2]) * 100) } : null;
      });
    if (!parts.length || parts.some((p) => !p)) {
      ctx.addIssue({ code: "custom", message: 'Components look like "Import duty: 20; VAT: 15"' });
      return z.NEVER;
    }
    return parts as { name: string; rateBps: number }[];
  }),
  notes: z
    .string()
    .trim()
    .max(500)
    .transform((v) => v || null),
  verified: z.boolean(),
});
export type DutyInput = z.infer<typeof dutyInput>;

export async function listDuty() {
  return db.select().from(schema.dutyConfig).orderBy(asc(schema.dutyConfig.country), asc(schema.dutyConfig.itemCategory));
}

/** Upserts by country + category. Duty figures are never hard-coded: this is the only source. */
export async function saveDuty(input: DutyInput, userId: string) {
  await db.transaction(async (tx) => {
    const [old] = await tx
      .select()
      .from(schema.dutyConfig)
      .where(sql`${schema.dutyConfig.country} = ${input.country} and ${schema.dutyConfig.itemCategory} = ${input.itemCategory}`);
    if (old) await tx.update(schema.dutyConfig).set({ ...input, updatedAt: new Date() }).where(eq(schema.dutyConfig.id, old.id));
    else await tx.insert(schema.dutyConfig).values(input);
    await audit(tx, "duty_config", `${input.country}:${input.itemCategory}`, old ?? null, input, userId);
  });
}

// --- Partner forwarder rate sheet ---------------------------------------------------------------

const MAX_SHEET_BYTES = 1_000_000;

/**
 * Pulls a partner forwarder's rate sheet (CSV in our rate-card format, e.g. a published Google Sheet)
 * and makes the forwarder's lanes match it: rows update the lane with the same name, new rows add
 * lanes, and the forwarder's lanes missing from the sheet are switched off. All or nothing.
 * `userId` is null when the daily job runs it.
 */
export async function syncForwarderSheet(opts: { url: string; forwarder: string; fetchImpl?: typeof fetch }, userId: string | null): Promise<{ added: number; updated: number; deactivated: number }> {
  if (!/^https:\/\//.test(opts.url)) throw new AdminError("The forwarder sheet URL must start with https://");
  const res = await (opts.fetchImpl ?? fetch)(opts.url, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
  if (!res.ok) throw new AdminError(`Couldn't download the forwarder sheet (${res.status}).`);
  const text = await res.text();
  if (text.length > MAX_SHEET_BYTES) throw new AdminError("The forwarder sheet is too big (max 1 MB).");
  const { cards, errors } = parseRateCsv(text);
  if (errors.length) throw new AdminError(`Forwarder sheet has errors: ${errors.slice(0, 3).join("; ")}`);
  const existing = await db.select({ id: schema.rateCards.id, name: schema.rateCards.name }).from(schema.rateCards).where(eq(schema.rateCards.forwarder, opts.forwarder));
  const byName = new Map(existing.map((r) => [r.name.trim().toLowerCase(), r.id]));
  const seen = new Set<string>();
  const prepared = cards.map((c) => {
    const id = byName.get(c.name.trim().toLowerCase()) ?? null;
    if (id) seen.add(id);
    return { ...c, id, forwarder: opts.forwarder, active: c.active };
  });
  const result = await importRateCards(prepared, userId);
  const stale = existing.filter((r) => !seen.has(r.id)).map((r) => r.id);
  if (stale.length) await db.update(schema.rateCards).set({ active: false }).where(inArray(schema.rateCards.id, stale));
  return { ...result, deactivated: stale.length };
}
