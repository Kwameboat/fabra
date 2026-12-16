import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

/**
 * Normalise a phone number to E.164 (e.g. "+233241234567").
 * Defaults to Ghana, so "024 123 4567" and "0241234567" work. Returns null if invalid.
 */
export function toE164(input: string, defaultCountry: CountryCode = "GH"): string | null {
  const cleaned = input.trim();
  if (!cleaned) return null;
  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** Display form, e.g. "+233 24 123 4567". */
export function formatPhone(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}

/** WhatsApp Cloud API wants the number without "+". */
export function toWhatsAppId(e164: string): string {
  return e164.replace(/^\+/, "");
}
