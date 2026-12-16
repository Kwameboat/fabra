import { describe, expect, it } from "vitest";
import { keywordOf, toWhatsAppText } from "@/lib/whatsapp/format";

describe("toWhatsAppText", () => {
  it("converts Markdown to WhatsApp formatting", () => {
    const md = "## Your quote\n\n**Total:** GHS 120\n- Air: 7 days\n* Sea: 45 days\n\nPay here: [Pay now](https://fabra.example/checkout/1) and use `CODE`.";
    expect(toWhatsAppText(md)).toBe("*Your quote*\n\n*Total:* GHS 120\n• Air: 7 days\n• Sea: 45 days\n\nPay here: Pay now: https://fabra.example/checkout/1 and use CODE.");
  });

  it("flattens tables", () => {
    expect(toWhatsAppText("| Method | Price |\n| --- | ---: |\n| Air | GHS 10 |")).toBe("Method · Price\nAir · GHS 10");
  });

  it("adds up to three source links not already in the text, made absolute", () => {
    const out = toWhatsAppText("See the link https://a.example/x", [
      { title: "A", url: "https://a.example/x" },
      { title: "Guide", url: "/ask/kb/sea-freight" },
      { title: "B", url: "https://b.example" },
      { title: "C", url: "https://c.example" },
      { title: "D", url: "https://d.example" },
    ], "https://fabra.example");
    expect(out).toBe("See the link https://a.example/x\n\nGuide: https://fabra.example/ask/kb/sea-freight\nB: https://b.example\nC: https://c.example");
  });

  it("keeps within WhatsApp's 4096 character limit", () => {
    expect(toWhatsAppText("x".repeat(5000))).toHaveLength(4096);
  });
});

describe("keywordOf", () => {
  it("recognises opt-out and opt-in words only as the whole message", () => {
    expect(keywordOf(" STOP ")).toBe("stop");
    expect(keywordOf("Start")).toBe("start");
    expect(keywordOf("please stop the order")).toBeNull();
    expect(keywordOf(null)).toBeNull();
  });
});
