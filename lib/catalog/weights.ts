/**
 * Typical per-piece shipping weights (kg) for products whose marketplace listing has no weight.
 * Used for shipping estimates on cards and product pages and in quotes (still marked "estimated":
 * the final freight is set when the parcel is weighed at the China warehouse).
 * First match wins, so more specific words come first. Words are matched in English and Chinese titles.
 */
const TYPICAL_WEIGHTS: { words: string[]; kg: number }[] = [
  { words: ["eyelash", "lashes", "假睫毛"], kg: 0.03 },
  { words: ["phone case", "phone cover", "手机壳"], kg: 0.05 },
  { words: ["earring", "necklace", "bracelet", "jewelry", "jewellery", "ring", "耳环", "项链", "手链", "饰品"], kg: 0.05 },
  { words: ["sunglasses", "glasses", "墨镜", "眼镜"], kg: 0.06 },
  { words: ["cable", "数据线"], kg: 0.06 },
  { words: ["bonnet", "headband", "hair clip", "scrunchie", "睡帽", "发箍", "发夹"], kg: 0.08 },
  { words: ["sock", "underwear", "panties", "袜", "内裤", "内衣"], kg: 0.08 },
  { words: ["earbuds", "earphone", "耳机"], kg: 0.15 },
  { words: ["watch", "手表"], kg: 0.15 },
  { words: ["baby", "kids clothes", "婴儿", "童装"], kg: 0.15 },
  { words: ["charger", "充电器"], kg: 0.15 },
  { words: ["t-shirt", "tshirt", "blouse", "T恤", "衬衫"], kg: 0.22 },
  { words: ["makeup brush", "cosmetic", "lipstick", "化妆", "口红"], kg: 0.25 },
  { words: ["wig", "hair bundle", "human hair", "假发"], kg: 0.35 },
  { words: ["led strip", "灯带"], kg: 0.3 },
  { words: ["dress", "skirt", "连衣裙", "裙"], kg: 0.35 },
  { words: ["slipper", "slides", "sandal", "拖鞋", "凉鞋"], kg: 0.45 },
  { words: ["trousers", "pants", "shorts", "裤"], kg: 0.45 },
  { words: ["jeans", "牛仔"], kg: 0.6 },
  { words: ["handbag", "purse", "wallet", "手提包", "钱包"], kg: 0.6 },
  { words: ["backpack", "双肩包", "书包"], kg: 0.8 },
  { words: ["sneaker", "shoes", "trainers", "运动鞋", "鞋"], kg: 0.9 },
  { words: ["fabric", "wax print", "ankara", "布"], kg: 1.0 },
  { words: ["kettle", "wok", "blender", "storage box", "水壶", "炒锅", "收纳箱"], kg: 1.5 },
];

/** Typical weight per piece from a product title, or null when no word matches. */
export function typicalWeightKg(text: string): number | null {
  const t = ` ${text.toLowerCase()} `;
  for (const { words, kg } of TYPICAL_WEIGHTS) {
    for (const w of words) {
      const word = w.toLowerCase();
      // Chinese words match anywhere; English words need a word start so "ring" doesn't match "string".
      if (/[\u3400-\u9fff]/.test(word) ? t.includes(word) : new RegExp(`[^a-z]${word.replace(/[-]/g, "\\-")}`).test(t)) return kg;
    }
  }
  return null;
}

/** Weight per piece used for shipping: the listing's weight, else a typical weight from the title, else the category default. */
export function shippingWeightKg(
  p: { weightKg?: number | null; titleEn: string; title?: string; category?: string },
  defaults: Record<string, number>,
): { kg: number; estimated: boolean } {
  if (p.weightKg && p.weightKg > 0) return { kg: p.weightKg, estimated: false };
  const typical = typicalWeightKg(`${p.titleEn} ${p.title ?? ""}`);
  return { kg: typical ?? defaults[p.category ?? "default"] ?? defaults.default ?? 0.5, estimated: true };
}
