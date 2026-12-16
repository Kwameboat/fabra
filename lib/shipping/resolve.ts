import { COUNTRY_CODES, countryName } from "./countries";

/** Cities and nicknames people type instead of a country. */
const ALIASES: Record<string, string> = {
  uk: "GB",
  england: "GB",
  britain: "GB",
  "great britain": "GB",
  london: "GB",
  manchester: "GB",
  birmingham: "GB",
  usa: "US",
  us: "US",
  america: "US",
  "united states": "US",
  "new york": "US",
  houston: "US",
  dubai: "AE",
  "abu dhabi": "AE",
  sharjah: "AE",
  uae: "AE",
  emirates: "AE",
  istanbul: "TR",
  turkiye: "TR",
  guangzhou: "CN",
  yiwu: "CN",
  shenzhen: "CN",
  shanghai: "CN",
  "hong kong": "HK",
  lagos: "NG",
  accra: "GH",
};

/** Ghana cities → region (for delivery fees). */
export const GH_CITY_REGION: Record<string, string> = {
  accra: "Greater Accra",
  tema: "Greater Accra",
  kumasi: "Ashanti",
  obuasi: "Ashanti",
  takoradi: "Western",
  "sekondi-takoradi": "Western",
  "cape coast": "Central",
  koforidua: "Eastern",
  ho: "Volta",
  tamale: "Northern",
  sunyani: "Bono",
  techiman: "Bono East",
  bolgatanga: "Upper East",
  wa: "Upper West",
};

/** "Dubai", "uk", "Germany", "DE" → ISO code (+ the city if one was given). */
export function resolvePlace(text: string): { country: string; city?: string } | null {
  const t = text.trim().toLowerCase().replace(/\.$/, "");
  if (!t) return null;
  if (/^[a-z]{2}$/.test(t) && COUNTRY_CODES.includes(t.toUpperCase())) return { country: t.toUpperCase() };
  if (ALIASES[t]) {
    const code = ALIASES[t]!;
    const isCity = countryName(code).toLowerCase() !== t && !["uk", "us", "usa", "uae", "america", "england", "britain", "great britain", "united states", "emirates", "turkiye"].includes(t);
    return isCity ? { country: code, city: text.trim().replace(/\b\w/g, (c) => c.toUpperCase()) } : { country: code };
  }
  if (GH_CITY_REGION[t]) return { country: "GH", city: text.trim().replace(/\b\w/g, (c) => c.toUpperCase()) };
  const byName = COUNTRY_CODES.find((c) => countryName(c).toLowerCase() === t);
  return byName ? { country: byName } : null;
}
