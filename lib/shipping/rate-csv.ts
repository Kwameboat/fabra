import { z } from "zod";
import { parseMajor } from "@/lib/money";
import { REGIONS } from "./countries";
import { CARGO_TYPES, SHIPPING_METHODS, type RateCardPricing, type Surcharges } from "./types";

/**
 * Rate cards as flat records: one row per lane in CSV import/export and the admin edit form.
 * Money is in major units of the card currency, surcharges in percent.
 */
export const RATE_CSV_HEADERS = [
  "id",
  "name",
  "origin_country",
  "origin_region",
  "origin_city",
  "dest_country",
  "dest_city",
  "method",
  "cargo_type",
  "pricing_type",
  "weight_breaks",
  "rounding_kg",
  "rate_per_cbm",
  "min_cbm",
  "container_price",
  "min_charge",
  "currency",
  "fuel_pct",
  "peak_pct",
  "special_cargo_pct",
  "origin_fee",
  "destination_fee",
  "volumetric_divisor",
  "transit_days_min",
  "transit_days_max",
  "forwarder",
  "valid_from",
  "valid_to",
  "active",
] as const;
export type RateCsvField = (typeof RATE_CSV_HEADERS)[number];

export interface RateCardInput {
  id: string | null;
  name: string;
  originCountry: string | null;
  originRegion: string | null;
  originCity: string | null;
  destCountry: string;
  destCity: string | null;
  method: (typeof SHIPPING_METHODS)[number];
  cargoType: (typeof CARGO_TYPES)[number];
  pricing: RateCardPricing;
  surcharges: Surcharges;
  volumetricDivisor: number | null;
  minChargeMinor: number;
  currency: "USD" | "GHS";
  transitDaysMin: number;
  transitDaysMax: number;
  forwarder: string | null;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

export class RateCardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateCardError";
  }
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be YYYY-MM-DD");
const pctToBps = (v: string | undefined, label: string) => {
  const s = opt(v);
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 500) throw new RateCardError(`${label} must be a percentage`);
  return Math.round(n * 100);
};

/** Validates one flat record into a rate card. Throws an Error with a readable message. */
export function rateCardFromRecord(r: Partial<Record<RateCsvField, string>>): RateCardInput {
  const currency = z.enum(["USD", "GHS"], { error: "currency must be USD or GHS" }).parse((opt(r.currency) ?? "USD").toUpperCase());
  const money = (v: string | undefined, label: string) => {
    const s = opt(v);
    if (!s) return 0;
    try {
      const m = parseMajor(s, currency);
      if (m < 0) throw new RateCardError("negative");
      return m;
    } catch {
      throw new RateCardError(`${label} must be an amount like 12.50`);
    }
  };
  const name = z.string().min(2, "name is required").max(120).parse(opt(r.name) ?? "");
  const originCountry = opt(r.origin_country)?.toUpperCase() ?? null;
  if (originCountry && !/^[A-Z]{2}$/.test(originCountry)) throw new RateCardError("origin_country must be a 2-letter code like CN");
  const originRegion = opt(r.origin_region);
  if (originRegion && !(REGIONS as readonly string[]).includes(originRegion)) throw new RateCardError(`origin_region must be one of: ${REGIONS.join(", ")}`);
  if (!originCountry && !originRegion) throw new RateCardError("Give origin_country or origin_region");
  const originCity = opt(r.origin_city);
  if (originCity && !originCountry) throw new RateCardError("origin_city needs origin_country");
  const destCountry = (opt(r.dest_country) ?? "GH").toUpperCase();
  if (!/^[A-Z]{2}$/.test(destCountry)) throw new RateCardError("dest_country must be a 2-letter code");
  const method = z.enum(SHIPPING_METHODS, { error: `method must be one of: ${SHIPPING_METHODS.join(", ")}` }).parse(opt(r.method));
  const cargoType = z.enum(CARGO_TYPES, { error: `cargo_type must be one of: ${CARGO_TYPES.join(", ")}` }).parse(opt(r.cargo_type) ?? "general");
  const type = opt(r.pricing_type) ?? (method === "air" || method === "express" ? "per_kg" : method === "sea_lcl" ? "per_cbm" : "per_container");

  let pricing: RateCardPricing;
  if (type === "per_kg") {
    const raw = opt(r.weight_breaks);
    if (!raw) throw new RateCardError("weight_breaks is required for per_kg, e.g. 0:10.00;21:9.00");
    const breaks = raw.split(/[;|]/).map((part) => {
      const [kg, rate] = part.split(":").map((x) => x?.trim());
      const minKg = Number(kg);
      if (!Number.isFinite(minKg) || minKg < 0 || !rate) throw new RateCardError(`weight_breaks: "${part}" should look like 21:9.00`);
      return { minKg, ratePerKgMinor: money(rate, "weight_breaks rate") };
    });
    const roundingKg = Number(opt(r.rounding_kg) ?? 0.5);
    if (!(roundingKg > 0)) throw new RateCardError("rounding_kg must be above 0");
    pricing = { type: "per_kg", breaks: breaks.sort((a, b) => a.minKg - b.minKg), roundingKg };
  } else if (type === "per_cbm") {
    const minCbm = Number(opt(r.min_cbm) ?? 1);
    if (!(minCbm >= 0)) throw new RateCardError("min_cbm must be 0 or more");
    pricing = { type: "per_cbm", ratePerCbmMinor: money(r.rate_per_cbm, "rate_per_cbm"), minCbm };
    if (!pricing.ratePerCbmMinor) throw new RateCardError("rate_per_cbm is required for per_cbm");
  } else if (type === "per_container") {
    pricing = { type: "per_container", priceMinor: money(r.container_price, "container_price") };
    if (!pricing.priceMinor) throw new RateCardError("container_price is required for per_container");
  } else {
    throw new RateCardError("pricing_type must be per_kg, per_cbm or per_container");
  }

  const int = (v: string | undefined, label: string, min = 0) => {
    const n = Number(opt(v));
    if (!Number.isInteger(n) || n < min) throw new RateCardError(`${label} must be a whole number`);
    return n;
  };
  const transitDaysMin = int(r.transit_days_min, "transit_days_min", 0);
  const transitDaysMax = int(r.transit_days_max, "transit_days_max", 0);
  if (transitDaysMax < transitDaysMin) throw new RateCardError("transit_days_max must be at least transit_days_min");
  const divisor = opt(r.volumetric_divisor);
  const validFrom = date.parse(opt(r.valid_from) ?? new Date().toISOString().slice(0, 10));
  const validTo = opt(r.valid_to) ? date.parse(opt(r.valid_to)) : null;
  if (validTo && validTo < validFrom) throw new RateCardError("valid_to is before valid_from");
  const id = opt(r.id);
  if (id && !z.uuid().safeParse(id).success) throw new RateCardError("id must be empty (new lane) or an existing id");

  return {
    id,
    name,
    originCountry,
    originRegion,
    originCity,
    destCountry,
    destCity: opt(r.dest_city),
    method,
    cargoType,
    pricing,
    surcharges: {
      fuelBps: pctToBps(r.fuel_pct, "fuel_pct"),
      peakBps: pctToBps(r.peak_pct, "peak_pct"),
      specialCargoBps: pctToBps(r.special_cargo_pct, "special_cargo_pct"),
      originFeeMinor: money(r.origin_fee, "origin_fee"),
      destinationFeeMinor: money(r.destination_fee, "destination_fee"),
    },
    volumetricDivisor: divisor ? int(divisor, "volumetric_divisor", 1) : null,
    minChargeMinor: money(r.min_charge, "min_charge"),
    currency,
    transitDaysMin,
    transitDaysMax,
    forwarder: opt(r.forwarder),
    validFrom,
    validTo,
    active: !/^(false|no|0|n)$/i.test(opt(r.active) ?? "true"),
  };
}

const major = (minor: number) => (minor / 100).toFixed(2);

/** A stored rate card as a flat record (for CSV export and the edit form). */
export function rateCardToRecord(c: Omit<RateCardInput, "id"> & { id: string }): Record<RateCsvField, string> {
  const p = c.pricing;
  return {
    id: c.id,
    name: c.name,
    origin_country: c.originCountry ?? "",
    origin_region: c.originRegion ?? "",
    origin_city: c.originCity ?? "",
    dest_country: c.destCountry,
    dest_city: c.destCity ?? "",
    method: c.method,
    cargo_type: c.cargoType,
    pricing_type: p.type,
    weight_breaks: p.type === "per_kg" ? p.breaks.map((b) => `${b.minKg}:${major(b.ratePerKgMinor)}`).join(";") : "",
    rounding_kg: p.type === "per_kg" ? String(p.roundingKg) : "",
    rate_per_cbm: p.type === "per_cbm" ? major(p.ratePerCbmMinor) : "",
    min_cbm: p.type === "per_cbm" ? String(p.minCbm) : "",
    container_price: p.type === "per_container" ? major(p.priceMinor) : "",
    min_charge: major(c.minChargeMinor),
    currency: c.currency,
    fuel_pct: String(c.surcharges.fuelBps / 100),
    peak_pct: String(c.surcharges.peakBps / 100),
    special_cargo_pct: String(c.surcharges.specialCargoBps / 100),
    origin_fee: major(c.surcharges.originFeeMinor),
    destination_fee: major(c.surcharges.destinationFeeMinor),
    volumetric_divisor: c.volumetricDivisor ? String(c.volumetricDivisor) : "",
    transit_days_min: String(c.transitDaysMin),
    transit_days_max: String(c.transitDaysMax),
    forwarder: c.forwarder ?? "",
    valid_from: c.validFrom,
    valid_to: c.validTo ?? "",
    active: c.active ? "true" : "false",
  };
}

/** RFC 4180-style CSV parser (quoted fields, "" escapes, CRLF or LF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Parses an uploaded rate sheet. All rows must be valid; errors name the line. */
export function parseRateCsv(text: string): { cards: RateCardInput[]; errors: string[] } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { cards: [], errors: ["The file has no rows. Export the current rate cards to see the format."] };
  // Undo the formula-injection guard our own export adds.
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const missing = ["name", "method"].filter((h) => !header.includes(h));
  if (missing.length) return { cards: [], errors: [`Missing columns: ${missing.join(", ")}`] };
  const cards: RateCardInput[] = [];
  const errors: string[] = [];
  rows.slice(1).forEach((cells, i) => {
    const rec = Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").replace(/^'(?=[=+\-@])/, "")])) as Partial<Record<RateCsvField, string>>;
    try {
      cards.push(rateCardFromRecord(rec));
    } catch (err) {
      const msg = err instanceof z.ZodError ? (err.issues[0]?.message ?? "invalid value") : (err as Error).message;
      errors.push(`Line ${i + 2}: ${msg}`);
    }
  });
  return { cards, errors };
}
