/** ISO 3166-1 alpha-2 countries and territories for the estimator's origin/destination pickers. */
export const COUNTRY_CODES = "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(" ");

const names = new Intl.DisplayNames(["en"], { type: "region" });

export function countryName(code: string): string {
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export function isCountryCode(code: string): boolean {
  return COUNTRY_CODES.includes(code.toUpperCase());
}

/** Countries sorted by name, for select boxes. */
export function countryOptions(): { code: string; name: string }[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name));
}

const EUROPE = new Set("AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SJ SK SM UA VA XK".split(" "));

/** Rate-card regions used for lane fallback (city -> country -> region -> Rest of world). */
export const REGIONS = ["China", "UAE", "UK", "USA", "Turkey", "Europe", "Rest of world"] as const;
export type Region = (typeof REGIONS)[number];

export function regionOf(country: string): Region {
  switch (country.toUpperCase()) {
    case "CN":
    case "HK":
      return "China";
    case "AE":
      return "UAE";
    case "GB":
      return "UK";
    case "US":
      return "USA";
    case "TR":
      return "Turkey";
    default:
      return EUROPE.has(country.toUpperCase()) ? "Europe" : "Rest of world";
  }
}

/** SEO route pages: /ship/<slug>. */
export const ROUTE_PAGES = [
  { slug: "china-to-ghana", origin: "CN", label: "China" },
  { slug: "uk-to-ghana", origin: "GB", label: "the UK" },
  { slug: "usa-to-ghana", origin: "US", label: "the USA" },
  { slug: "dubai-to-ghana", origin: "AE", label: "Dubai (UAE)" },
  { slug: "turkey-to-ghana", origin: "TR", label: "Turkey" },
] as const;
