import { describe, expect, it } from "vitest";
import { checkProhibited, type ProhibitedRule } from "@/lib/pricing/prohibited";

const rules: ProhibitedRule[] = [
  { name: "Weapons", rule: "prohibited", keywords: ["gun", "knife", "taser", "枪"], message: "We can't ship weapons." },
  { name: "Replicas", rule: "prohibited", keywords: ["replica", "1:1", "高仿"], message: "No counterfeit goods." },
  { name: "Medicines", rule: "restricted", keywords: ["medicine", "tablets"], message: "Needs a permit." },
  { name: "Liquids", rule: "sea_only", keywords: ["perfume", "liquid"], message: "Sea or special handling only." },
  { name: "Empty", rule: "prohibited", keywords: [" "], message: "ignored" },
];

describe("checkProhibited", () => {
  it("blocks prohibited keywords as whole words", () => {
    expect(checkProhibited({ titleEn: "Folding knife with clip" }, rules).blocked).toBe(true);
    expect(checkProhibited({ titleEn: "Knifeless cutting board" }, rules).blocked).toBe(false);
    expect(checkProhibited({ titleEn: "Begun beginner guide" }, rules).blocked).toBe(false);
  });

  it("matches Chinese keywords in the original title", () => {
    const r = checkProhibited({ titleEn: "Designer bag", title: "高仿名牌包" }, rules);
    expect(r.blocked).toBe(true);
    expect(r.matches[0]?.name).toBe("Replicas");
  });

  it("matches keywords with punctuation", () => {
    expect(checkProhibited({ titleEn: "Watch 1:1 copy" }, rules).blocked).toBe(true);
  });

  it("treats restricted items as blocked for self-service quotes", () => {
    expect(checkProhibited({ titleEn: "Vitamin tablets 60 pcs" }, rules).blocked).toBe(true);
  });

  it("flags liquids and battery categories as special goods without blocking", () => {
    expect(checkProhibited({ titleEn: "Perfume 100ml" }, rules)).toMatchObject({ blocked: false, specialGoods: true });
    expect(checkProhibited({ titleEn: "Smart watch", category: "electronics_battery" }, rules)).toMatchObject({ blocked: false, specialGoods: true });
    expect(checkProhibited({ titleEn: "Cotton T-shirt", category: "clothing" }, rules)).toMatchObject({ blocked: false, specialGoods: false, matches: [] });
  });
});
