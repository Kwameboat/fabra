import { describe, expect, it } from "vitest";
import { parseRange } from "@/lib/admin/reports";
import { toCsv } from "@/lib/csv";

describe("toCsv", () => {
  it("quotes commas, quotes and newlines and uses CRLF", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"'], ["line\nbreak", null]])).toBe('a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",\r\n');
  });

  it("neutralises spreadsheet formulas in text but keeps negative numbers", () => {
    expect(toCsv(["v"], [["=HYPERLINK(\"x\")"], ["+1"], ["@SUM(A1)"], [-1500]])).toBe('v\r\n"\'=HYPERLINK(""x"")"\r\n\'+1\r\n\'@SUM(A1)\r\n-1500\r\n');
  });
});

describe("parseRange", () => {
  const now = new Date("2026-12-16T15:00:00Z");
  it("defaults to the last 30 days including today", () => {
    const r = parseRange(undefined, undefined, now);
    expect(r.fromText).toBe("2026-11-17");
    expect(r.toText).toBe("2026-12-16");
    expect(r.to.toISOString()).toBe("2026-12-17T00:00:00.000Z");
  });

  it("takes inclusive dates and ignores malformed ones", () => {
    const r = parseRange("2026-12-01", "2026-12-31", now);
    expect(r.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(r.to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(parseRange("01/12/2026", "x", now).toText).toBe("2026-12-16");
  });
});
