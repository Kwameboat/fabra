import { describe, expect, it } from "vitest";
import { formatPhone, toE164, toWhatsAppId } from "@/lib/phone";

describe("toE164", () => {
  it.each([
    ["0241234567", "+233241234567"],
    ["024 123 4567", "+233241234567"],
    ["+233 24 123 4567", "+233241234567"],
    ["233241234567", "+233241234567"],
    ["0201112222", "+233201112222"],
    ["0551234567", "+233551234567"],
    ["+44 7911 123456", "+447911123456"],
  ])("normalises %s", (input, expected) => {
    expect(toE164(input.startsWith("233") ? `+${input}` : input)).toBe(expected);
  });

  it.each(["", "   ", "12", "abc", "024123"])("rejects %j", (input) => {
    expect(toE164(input)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats for display", () => {
    expect(formatPhone("+233241234567")).toBe("+233 24 123 4567");
  });
  it("returns input when unparseable", () => {
    expect(formatPhone("nope")).toBe("nope");
  });
  it("strips plus for WhatsApp", () => {
    expect(toWhatsAppId("+233241234567")).toBe("233241234567");
  });
});
