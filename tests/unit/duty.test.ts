import { describe, expect, it } from "vitest";
import { effectiveBps, formatComponents, parseComponentText, parseComponents } from "@/lib/duty/components";
import { ghanaComponents, ghanaDutyRows } from "@/lib/duty/ghana";
import { applyExtraction, checkSourceUrl, extractLevyRates, htmlToText, levyKeyOf } from "@/lib/duty/watch";

describe("duty components", () => {
  it("cascades VAT, NHIL and GETFund on CIF plus duty", () => {
    // 20% duty; 20% of taxes on (CIF + duty) = 24% of CIF; 1.45% levies + 2% SIL on CIF.
    expect(effectiveBps(ghanaComponents("clothing"))).toBe(2000 + 2400 + 145 + 200);
    expect(effectiveBps(ghanaComponents("electronics_battery"))).toBe(1000 + 2200 + 145);
  });

  it("treats old flat rows as % of CIF", () => {
    expect(effectiveBps(parseComponents([{ name: "Duties and taxes (combined) [VERIFY]", rateBps: 2000 }]))).toBe(2000);
    expect(parseComponents([{ name: "", rateBps: 1 }, "junk", { name: "ok", rateBps: 5 }])).toEqual([{ name: "ok", rateBps: 5, base: "cif" }]);
  });

  it("round-trips the admin text format", () => {
    const comps = ghanaComponents("shoes");
    const text = formatComponents(comps);
    expect(text).toContain("VAT: 15 on CIF+duty");
    const back = parseComponentText(text)!;
    expect(effectiveBps(back)).toBe(effectiveBps(comps));
    expect(parseComponentText("VAT fifteen")).toBeNull();
  });

  it("loads every category unverified", () => {
    const rows = ghanaDutyRows();
    expect(rows.map((r) => r.itemCategory)).toContain("default");
    expect(rows.every((r) => !r.verified)).toBe(true);
  });
});

describe("duty watcher text reading", () => {
  const page = htmlToText(`<html><script>var vat = "99%";</script><body>
    <h2>Levies on imports</h2>
    <table><tr><td>ECOWAS Levy</td><td>0.5%</td></tr><tr><td>African Union Import Levy</td><td>0.2&#37;</td></tr>
    <tr><td>EXIM Levy</td><td>0.75%</td></tr><tr><td>Special Import Levy</td><td>2%</td></tr></table>
    <p>VAT is charged at 16% of the duty-inclusive value. NHIL 2.5% and GETFund Levy 2.5% also apply.</p>
    <p>The COVID-19 Health Recovery Levy was abolished from 1 January 2026.</p>
    <p>The VAT Act, 2025 (Act 1151) took effect in 2026.</p></body></html>`);

  it("reads one rate per levy and ignores scripts", () => {
    const x = extractLevyRates(page);
    expect(x.rates).toEqual({ "ECOWAS levy": 50, "AU levy": 20, "EXIM levy": 75, "Special Import Levy": 200, VAT: 1600, NHIL: 250, GETFund: 250 });
    expect(x.abolished).toEqual(["COVID-19 levy"]);
    expect(x.ambiguous).toEqual([]);
  });

  it("flags a levy with two different rates instead of guessing", () => {
    const x = extractLevyRates("NHIL is 2.5%. Later on: NHIL rate 5% for imports.\n\nThe EXIM Levy rises from 0.75% to 1%.");
    expect(x.ambiguous.sort()).toEqual(["EXIM levy", "NHIL"]);
    expect(x.rates).toEqual({});
  });

  it("changes only levies the row already has", () => {
    const x = extractLevyRates(page);
    const { components, changes } = applyExtraction(ghanaComponents("default"), x);
    expect(changes).toEqual(["VAT 15% → 16%"]);
    expect(components.find((c) => c.name === "VAT")!.rateBps).toBe(1600);
    expect(components.find((c) => c.name.startsWith("Import duty"))!.rateBps).toBe(2000);
    expect(applyExtraction([{ name: "COVID-19 Health Recovery Levy", rateBps: 100, base: "cif" }], x)).toEqual({ components: [], changes: ["COVID-19 Health Recovery Levy 1% → removed (abolished)"] });
  });

  it("matches our component names to levies", () => {
    expect(levyKeyOf("GETFund levy")).toBe("GETFund");
    expect(levyKeyOf("Import duty (ECOWAS CET)")).toBeNull();
  });

  it("only watches official https pages", () => {
    expect(checkSourceUrl("https://gra.gov.gh/customs/x/")).toBe("https://gra.gov.gh/customs/x/");
    expect(() => checkSourceUrl("http://gra.gov.gh/")).toThrow();
    expect(() => checkSourceUrl("https://gra.gov.gh.evil.com/")).toThrow();
    expect(() => checkSourceUrl("http://169.254.169.254/")).toThrow();
  });
});
