import type { DutyComponent } from "./components";

/**
 * Ghana import charges on general goods, from GRA's published rates as of 16 Dec 2026.
 * - Import duty: ECOWAS Common External Tariff band for the HS code (0, 5, 10, 20 or 35%).
 * - VAT 15%, NHIL 2.5%, GETFund 2.5% on customs value plus duty (VAT Act 2025, in force 1 Jan 2026;
 *   NHIL/GETFund still cascade on imports). COVID-19 Health Recovery Levy abolished 1 Jan 2026.
 * - ECOWAS levy 0.5%, AU levy 0.2%, EXIM levy 0.75% on CIF; Special Import Levy 2% on covered goods.
 * Sources: gra.gov.gh (customs, HS code search, VAT notices), EY Global Tax News 2026-0163,
 * trade.gov Ghana import tariffs. Every row still needs a licensed customs broker to confirm the
 * HS code band for the goods; that is what the "verified" tick in /admin means.
 */
export const GH_LEVIES: DutyComponent[] = [
  { name: "VAT", rateBps: 1500, base: "cif_plus_duty", kind: "tax" },
  { name: "NHIL", rateBps: 250, base: "cif_plus_duty", kind: "tax" },
  { name: "GETFund levy", rateBps: 250, base: "cif_plus_duty", kind: "tax" },
  { name: "ECOWAS levy", rateBps: 50, base: "cif", kind: "levy" },
  { name: "AU levy", rateBps: 20, base: "cif", kind: "levy" },
  { name: "EXIM levy", rateBps: 75, base: "cif", kind: "levy" },
];
export const SPECIAL_IMPORT_LEVY: DutyComponent = { name: "Special Import Levy", rateBps: 200, base: "cif", kind: "levy" };

/** ECOWAS CET band per FaBraH item category (typical HS headings; a broker confirms the exact line). */
export const GH_CATEGORY_BANDS: Record<string, { dutyBps: number; specialLevy: boolean; hs: string }> = {
  default: { dutyBps: 2000, specialLevy: true, hs: "consumer goods, most CET lines at 20%" },
  clothing: { dutyBps: 2000, specialLevy: true, hs: "HS 61, 62 (garments)" },
  shoes: { dutyBps: 2000, specialLevy: true, hs: "HS 64 (footwear)" },
  beauty: { dutyBps: 2000, specialLevy: true, hs: "HS 3303–3305 (perfume, make-up, hair care)" },
  home: { dutyBps: 2000, specialLevy: true, hs: "HS 8418 (fridges), 8450 (washing machines), 94 (furniture)" },
  electronics: { dutyBps: 2000, specialLevy: true, hs: "HS 8528 (TVs), 8516, 8519–8527 (appliances, audio)" },
  electronics_battery: { dutyBps: 1000, specialLevy: false, hs: "HS 8517.13 (phones), 8471.30 (laptops); band to confirm" },
};

export const GH_DUTY_SOURCE_NOTE = "Loaded from GRA's published rates (16 Dec 2026): ECOWAS CET band + VAT/NHIL/GETFund on CIF+duty + ECOWAS, AU, EXIM levies. Confirm the HS band with a licensed customs broker.";

export function ghanaComponents(category: string, levies: DutyComponent[] = GH_LEVIES): DutyComponent[] {
  const band = GH_CATEGORY_BANDS[category] ?? GH_CATEGORY_BANDS.default!;
  return [{ name: "Import duty (ECOWAS CET)", rateBps: band.dutyBps, base: "cif", kind: "duty" }, ...levies, ...(band.specialLevy ? [SPECIAL_IMPORT_LEVY] : [])];
}

export function ghanaDutyRows(levies: DutyComponent[] = GH_LEVIES) {
  return Object.entries(GH_CATEGORY_BANDS).map(([itemCategory, band]) => ({
    country: "GH",
    itemCategory,
    components: ghanaComponents(itemCategory, levies),
    notes: `${GH_DUTY_SOURCE_NOTE} Typical HS: ${band.hs}.`,
    verified: false,
  }));
}
