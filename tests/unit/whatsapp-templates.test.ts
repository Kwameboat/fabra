import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOCK_WHATSAPP_APP_SECRET, signMeta, verifyMetaSignature } from "@/lib/whatsapp/signature";
import { renderTemplate, templateComponents, TEMPLATES, type TemplateName } from "@/lib/whatsapp/templates";

describe("WhatsApp template registry", () => {
  const names = Object.keys(TEMPLATES) as TemplateName[];

  it("has every order update the spec lists", () => {
    for (const n of ["order_received", "payment_confirmed", "order_purchased", "qc_ready", "shipped", "arrived_ghana", "ready_for_pickup", "out_for_delivery", "delivered", "balance_due", "refund_issued", "quote_expiring"]) {
      expect(names).toContain(n);
    }
  });

  it("uses positional placeholders that match the parameter list", () => {
    for (const n of names) {
      const def = TEMPLATES[n];
      expect(def.name).toBe(n);
      const found = [...def.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
      expect(new Set(found)).toEqual(new Set(def.params.map((_, i) => i + 1)));
    }
  });

  it("is documented with the exact text in docs/whatsapp-templates.md", () => {
    const doc = readFileSync("docs/whatsapp-templates.md", "utf8");
    for (const n of names) {
      expect(doc).toContain(`\`${n}\``);
      expect(doc).toContain(TEMPLATES[n].body);
    }
  });

  it("renders parameters into the body", () => {
    expect(renderTemplate("balance_due", { order: "FB-1001", amount: "GH₵25.00", reason: "actual shipping weight" })).toBe(
      "Order FB-1001 needs a balance of GH₵25.00 (actual shipping weight). Please pay it so we can hand over your items.",
    );
  });

  it("builds Cloud API components with the URL button suffix", () => {
    const c = templateComponents("shipped", { order: "FB-1", method: "air", days: "7–10" }, "orders/abc");
    expect(c[0]).toEqual({ type: "body", parameters: [{ type: "text", text: "FB-1" }, { type: "text", text: "air" }, { type: "text", text: "7–10" }] });
    expect(c[1]).toEqual({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "orders/abc" }] });
    expect(templateComponents("shipped", { order: "FB-1", method: "air", days: "7" })).toHaveLength(1);
  });
});

describe("Meta webhook signature", () => {
  const body = '{"object":"whatsapp_business_account"}';
  it("accepts the right signature and rejects anything else", () => {
    const sig = signMeta(body, MOCK_WHATSAPP_APP_SECRET);
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifyMetaSignature(body, sig, MOCK_WHATSAPP_APP_SECRET)).toBe(true);
    expect(verifyMetaSignature(`${body} `, sig, MOCK_WHATSAPP_APP_SECRET)).toBe(false);
    expect(verifyMetaSignature(body, sig, "other")).toBe(false);
    expect(verifyMetaSignature(body, sig.replace("sha256=", ""), MOCK_WHATSAPP_APP_SECRET)).toBe(false);
    expect(verifyMetaSignature(body, null, MOCK_WHATSAPP_APP_SECRET)).toBe(false);
    expect(verifyMetaSignature(body, sig, "")).toBe(false);
  });
});
