/**
 * Estimator seed data (§4.7): PLACEHOLDER rate cards to Ghana and an item preset library.
 * Replace every rate card with your forwarders' real rate sheets (Admin > Shipping > CSV import).
 */
type Method = "express" | "air" | "sea_lcl" | "sea_fcl_20" | "sea_fcl_40";

interface Lane {
  label: string;
  originCountry: string | null;
  originRegion: string;
  air?: { breaks: [number, number][]; days: [number, number] };
  express?: { breaks: [number, number][]; days: [number, number] };
  lcl?: { perCbm: number; days: [number, number] };
  fcl20?: { price: number; days: [number, number] };
  fcl40?: { price: number; days: [number, number] };
}

// USD cents. Rough placeholders only.
const LANES: Lane[] = [
  { label: "China", originCountry: "CN", originRegion: "China", express: { breaks: [[0, 1800], [21, 1500]], days: [4, 7] }, fcl20: { price: 350000, days: [45, 60] }, fcl40: { price: 550000, days: [45, 60] } },
  { label: "UAE", originCountry: "AE", originRegion: "UAE", air: { breaks: [[0, 700], [46, 600], [100, 500]], days: [5, 8] }, express: { breaks: [[0, 1500], [21, 1300]], days: [3, 5] }, lcl: { perCbm: 18000, days: [30, 40] }, fcl20: { price: 280000, days: [30, 40] } },
  { label: "UK", originCountry: "GB", originRegion: "UK", air: { breaks: [[0, 800], [46, 700], [100, 600]], days: [5, 10] }, express: { breaks: [[0, 2000], [21, 1700]], days: [3, 5] }, lcl: { perCbm: 15000, days: [30, 45] }, fcl20: { price: 250000, days: [30, 45] }, fcl40: { price: 420000, days: [30, 45] } },
  { label: "USA", originCountry: "US", originRegion: "USA", air: { breaks: [[0, 900], [46, 800], [100, 700]], days: [7, 12] }, express: { breaks: [[0, 2200], [21, 1900]], days: [3, 6] }, lcl: { perCbm: 17000, days: [35, 50] }, fcl20: { price: 300000, days: [35, 50] } },
  { label: "Turkey", originCountry: "TR", originRegion: "Turkey", air: { breaks: [[0, 750], [46, 650], [100, 550]], days: [6, 10] }, lcl: { perCbm: 16000, days: [30, 40] } },
  { label: "Europe", originCountry: null, originRegion: "Europe", air: { breaks: [[0, 850], [46, 750]], days: [6, 12] }, express: { breaks: [[0, 2100]], days: [3, 6] }, lcl: { perCbm: 16000, days: [30, 45] } },
  { label: "Rest of world", originCountry: null, originRegion: "Rest of world", air: { breaks: [[0, 1200], [46, 1100]], days: [7, 14] }, express: { breaks: [[0, 2500]], days: [4, 8] } },
];

const METHOD_NAME: Record<Method, string> = { express: "express", air: "air", sea_lcl: "sea LCL", sea_fcl_20: "sea FCL 20ft", sea_fcl_40: "sea FCL 40ft" };

export function estimatorRateCards() {
  const cards = [];
  for (const l of LANES) {
    const base = {
      originCountry: l.originCountry,
      originRegion: l.originRegion,
      destCountry: "GH",
      cargoType: "general" as const,
      currency: "USD" as const,
      forwarder: "Placeholder forwarder",
      validFrom: "2026-01-01",
      isPlaceholder: true,
    };
    const card = (method: Method, pricing: object, days: [number, number], extra: Record<string, unknown>) => ({
      ...base,
      name: `${l.label} → Ghana ${METHOD_NAME[method]} (PLACEHOLDER)`,
      method,
      pricing,
      transitDaysMin: days[0],
      transitDaysMax: days[1],
      ...extra,
    });
    const perKg = (b: [number, number][]) => ({ type: "per_kg", roundingKg: 0.5, breaks: b.map(([minKg, ratePerKgMinor]) => ({ minKg, ratePerKgMinor })) });
    if (l.air) cards.push(card("air", perKg(l.air.breaks), l.air.days, { volumetricDivisor: 6000, minChargeMinor: 2500, surcharges: { fuelBps: 500, peakBps: 0, specialCargoBps: 3000, originFeeMinor: 0, destinationFeeMinor: 1500 } }));
    if (l.express) cards.push(card("express", perKg(l.express.breaks), l.express.days, { volumetricDivisor: 5000, minChargeMinor: 4000, surcharges: { fuelBps: 1500, peakBps: 0, specialCargoBps: 2000, originFeeMinor: 0, destinationFeeMinor: 0 } }));
    if (l.lcl) cards.push(card("sea_lcl", { type: "per_cbm", ratePerCbmMinor: l.lcl.perCbm, minCbm: 1 }, l.lcl.days, { volumetricDivisor: null, minChargeMinor: 10000, surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 1000, originFeeMinor: 5000, destinationFeeMinor: 10000 } }));
    if (l.fcl20) cards.push(card("sea_fcl_20", { type: "per_container", priceMinor: l.fcl20.price }, l.fcl20.days, { volumetricDivisor: null, minChargeMinor: 0, surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 25000, destinationFeeMinor: 40000 } }));
    if (l.fcl40) cards.push(card("sea_fcl_40", { type: "per_container", priceMinor: l.fcl40.price }, l.fcl40.days, { volumetricDivisor: null, minChargeMinor: 0, surcharges: { fuelBps: 0, peakBps: 0, specialCargoBps: 0, originFeeMinor: 30000, destinationFeeMinor: 50000 } }));
  }
  return cards;
}

/** Typical weights and packed sizes (cm, kg). Staff can edit them in Admin > Shipping > Presets. */
export const ITEM_PRESETS = [
  { slug: "phone", name: "Phone", icon: "📱", category: "electronics_battery", cargoType: "batteries" as const, weightKg: "0.5", lengthCm: "18", widthCm: "10", heightCm: "6" },
  { slug: "laptop", name: "Laptop", icon: "💻", category: "electronics_battery", cargoType: "batteries" as const, weightKg: "3", lengthCm: "45", widthCm: "32", heightCm: "10" },
  { slug: "tv-55", name: 'TV 55"', icon: "📺", category: "electronics", cargoType: "fragile" as const, weightKg: "25", lengthCm: "135", widthCm: "85", heightCm: "18" },
  { slug: "fridge", name: "Fridge", icon: "🧊", category: "home", cargoType: "general" as const, weightKg: "70", lengthCm: "70", widthCm: "70", heightCm: "180" },
  { slug: "washing-machine", name: "Washing machine", icon: "🫧", category: "home", cargoType: "general" as const, weightKg: "65", lengthCm: "60", widthCm: "60", heightCm: "90" },
  { slug: "clothes-bag", name: "Bag of clothes", icon: "👕", category: "clothing", cargoType: "general" as const, weightKg: "15", lengthCm: "60", widthCm: "40", heightCm: "40" },
  { slug: "shoes", name: "Pair of shoes (boxed)", icon: "👟", category: "shoes", cargoType: "general" as const, weightKg: "1.2", lengthCm: "35", widthCm: "22", heightCm: "13" },
  { slug: "car-tyre", name: "Car tyre", icon: "🛞", category: "default", cargoType: "general" as const, weightKg: "10", lengthCm: "65", widthCm: "65", heightCm: "22" },
  { slug: "motorbike", name: "Motorbike", icon: "🏍️", category: "default", cargoType: "general" as const, weightKg: "110", lengthCm: "200", widthCm: "80", heightCm: "110" },
  { slug: "small-box", name: "Small box", icon: "📦", category: "default", cargoType: "general" as const, weightKg: "5", lengthCm: "30", widthCm: "30", heightCm: "30" },
  { slug: "medium-box", name: "Medium box", icon: "📦", category: "default", cargoType: "general" as const, weightKg: "12", lengthCm: "45", widthCm: "45", heightCm: "45" },
  { slug: "large-box", name: "Large box", icon: "📦", category: "default", cargoType: "general" as const, weightKg: "25", lengthCm: "60", widthCm: "60", heightCm: "60" },
].map((p, i) => ({ ...p, sortOrder: i }));
