/** Pure prohibited/restricted item check (§8). Keyword match on the English and original titles. */
export interface ProhibitedRule {
  name: string;
  rule: "prohibited" | "restricted" | "sea_only" | "surcharge";
  keywords: string[];
  message: string;
}

export interface ProhibitedCheck {
  blocked: boolean;
  /** Batteries/liquids: allowed by sea, or by air with the special-goods surcharge. */
  specialGoods: boolean;
  matches: ProhibitedRule[];
}

const BATTERY_CATEGORIES = new Set(["electronics_battery"]);

export function checkProhibited(
  item: { titleEn: string; title?: string; category?: string },
  rules: ProhibitedRule[],
): ProhibitedCheck {
  const hay = ` ${item.titleEn} ${item.title ?? ""} `.toLowerCase();
  const matches = rules.filter((r) =>
    r.keywords.some((k) => {
      const kw = k.toLowerCase().trim();
      if (!kw) return false;
      // Latin keywords match whole words; CJK keywords match anywhere.
      return /[a-z0-9]/.test(kw) ? new RegExp(`[^a-z0-9]${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z0-9]`).test(hay) : hay.includes(kw);
    }),
  );
  const blocked = matches.some((m) => m.rule === "prohibited" || m.rule === "restricted");
  const specialGoods =
    matches.some((m) => m.rule === "sea_only" || m.rule === "surcharge") || (!!item.category && BATTERY_CATEGORIES.has(item.category));
  return { blocked, specialGoods, matches };
}
