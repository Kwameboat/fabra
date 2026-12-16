import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { receiptSignature, receiptUrl, verifyReceiptSignature } from "@/lib/receipts/link";
import { buildReceiptPdf, pdfSafe, receiptMoney } from "@/lib/receipts/pdf";

describe("receipt links", () => {
  it("signs references so only the right link opens a receipt", () => {
    const sig = receiptSignature("FB-1001-abc");
    expect(sig).toHaveLength(32);
    expect(verifyReceiptSignature("FB-1001-abc", sig)).toBe(true);
    expect(verifyReceiptSignature("FB-1002-abc", sig)).toBe(false);
    expect(verifyReceiptSignature("FB-1001-abc", null)).toBe(false);
    expect(verifyReceiptSignature("FB-1001-abc", "short")).toBe(false);
    expect(receiptUrl("FB-1001-abc")).toMatch(/\/receipts\/FB-1001-abc\?sig=[\w-]{32}$/);
  });
});

describe("receipt PDF", () => {
  it("formats money in GHS without the cedi sign", () => {
    expect(receiptMoney(123450)).toBe("GHS 1,234.50");
    expect(receiptMoney(5)).toBe("GHS 0.05");
    expect(receiptMoney(-250)).toBe("-GHS 2.50");
  });

  it("replaces characters the standard fonts can't draw", () => {
    expect(pdfSafe("Sneakers 运动鞋 “new”")).toBe('Sneakers ? "new"');
    expect(pdfSafe("GH₵10")).toBe("GHS 10");
  });

  it("builds a one-page A4 PDF", async () => {
    const bytes = await buildReceiptPdf({
      orderNumber: "FB-1001",
      reference: "FB-1001-xyz",
      kind: "initial",
      paidAt: new Date("2026-12-16T10:00:00Z"),
      channel: "mobile_money",
      customer: { name: "Ama", phone: "024 123 4567" },
      lines: [
        { label: "Goods (运动鞋 x2)", amountMinor: 50000 },
        { label: "Freight (estimate)", amountMinor: 12000 },
      ],
      totalMinor: 62000,
      delivery: "Pickup: Accra Central",
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toContain("FB-1001-xyz");
  });
});
